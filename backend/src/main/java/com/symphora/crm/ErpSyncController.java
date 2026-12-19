package com.symphora.crm;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.URI;
import java.time.*;
import java.util.*;
import java.util.concurrent.locks.ReentrantLock;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;

/**
 * Read-only, explicitly authorised ERP adapter. No customer data is copied unless
 * ERP_SYNC_ENABLED=true AND a sanctioned access token and exact customer endpoint are set.
 * The ERP URL is never provided by a browser/user request (prevents SSRF).
 */
@Service
class ErpSyncService {
    private final JdbcClient db;
    private final RestClient rest;
    private final boolean enabled;
    private final boolean includeNotes;
    private final String endpoint;
    private final String ownerId;
    private final String token;
    private final ReentrantLock lock=new ReentrantLock();

    ErpSyncService(JdbcClient db, RestClient.Builder rest,
       @Value("${ERP_SYNC_ENABLED:false}") boolean enabled,
       @Value("${ERP_SYNC_NOTES:false}") boolean includeNotes,
       @Value("${ERP_CUSTOMERS_URL:}") String endpoint,
       @Value("${ERP_OWNER_SALES_ID:}") String ownerId,
       @Value("${ERP_ACCESS_TOKEN:}") String token) {
        this.db=db; this.rest=rest.build();
        this.enabled=enabled; this.includeNotes=includeNotes;
        this.endpoint=endpoint.trim(); this.ownerId=ownerId.trim(); this.token=token.trim();
    }

    boolean configured() {
        if(!enabled || endpoint.isBlank() || ownerId.isBlank() || token.isBlank()) return false;
        try {
            URI uri=URI.create(endpoint);
            return "https".equals(uri.getScheme()) && "erp.irelax.com".equalsIgnoreCase(uri.getHost())
                && uri.getUserInfo()==null && (uri.getPort()==-1 || uri.getPort()==443)
                && uri.getFragment()==null;
        } catch (IllegalArgumentException ex) { return false; }
    }

    Map<String,Object> status() {
        Map<String,Object> state=new LinkedHashMap<>();
        state.put("enabled",enabled);
        state.put("configured",configured());
        var last=db.sql("SELECT finished_at FROM erp_sync_runs WHERE status='SUCCESS' ORDER BY id DESC LIMIT 1")
            .query((r,n)->r.getTimestamp(1).toInstant().toString()).optional();
        state.put("lastSuccessAt",last.orElse(null));
        state.put("running",lock.isLocked());
        return state;
    }

    private static String text(JsonNode data, String field, int max) {
        JsonNode value=data.path(field);
        if(value.isNull() || value.isMissingNode()) return null;
        String v=value.asText("").trim();
        return v.isBlank() ? null : v.substring(0,Math.min(v.length(),max));
    }

    static boolean assignedTo(JsonNode customer,String ownerId) {
        if(ownerId==null || ownerId.isBlank()) return false;
        if(ownerId.equals(customer.path("ownerSalesId").asText())) return true;
        for(JsonNode candidate:customer.path("owners")) {
            if(ownerId.equals(candidate.path("id").asText())) return true;
        }
        return false;
    }

    private URI pageUri(int page) {
        return UriComponentsBuilder.fromUriString(endpoint)
            .replaceQueryParam("page",page)
            .replaceQueryParam("pageSize",100)
            .replaceQueryParam("ownerSalesId",ownerId)
            .build().encode().toUri();
    }

    Map<String,Object> sync() {
        if(!configured()) throw new ResponseStatusException(HttpStatus.CONFLICT,
            "ERP sync is not configured. An authorised ERP API token, customer URL and owner ID are required.");
        if(!lock.tryLock()) throw new ResponseStatusException(HttpStatus.CONFLICT,"ERP sync already running");
        int fetched=0,inserted=0,updated=0,skipped=0;
        Long runId=null;
        try {
            runId=db.sql("INSERT INTO erp_sync_runs(status) VALUES('FAILED') RETURNING id")
                .query(Long.class).single();
            boolean complete=false;
            for(int page=1;page<=50;page++) {
                JsonNode response=rest.get().uri(pageUri(page))
                    .headers(h->h.setBearerAuth(token))
                    .retrieve().body(JsonNode.class);
                if(response==null || !response.path("customers").isArray()) {
                    throw new IllegalStateException("ERP response does not contain customers array");
                }
                JsonNode rows=response.path("customers");
                int thisPageSize=response.path("meta").path("pageSize").asInt(100);
                int total=response.path("meta").path("total").asInt(-1);
                if(thisPageSize<1) throw new IllegalStateException("Invalid ERP pageSize");
                for(JsonNode row:rows) {
                    fetched++;
                    if(!assignedTo(row,ownerId)) { skipped++; continue; }
                    String remoteId=text(row,"id",100);
                    String name=text(row,"name",160);
                    String phone;
                    try { phone=PhoneNumbers.normalize(text(row,"phone",60)); }
                    catch(Exception ignored) { skipped++; continue; }
                    if(remoteId==null || name==null) { skipped++; continue; }
                    boolean exists=db.sql("SELECT 1 FROM customers WHERE erp_customer_id=:rid")
                        .param("rid",remoteId).query(Integer.class).optional().isPresent();
                    try {
                        db.sql("""
                           INSERT INTO customers(
                             name,phone,email,source,location,erp_customer_id,erp_owner_id,
                             erp_updated_at,erp_last_synced_at,erp_order_count,
                             erp_total_spend_cents,erp_next_follow_up_at,erp_budget_range,
                             erp_notes,do_not_email)
                           VALUES(:name,:phone,:email,:source,:location,:rid,:owner,
                             :updatedAt,now(),:orders,:spent,:followUp,:budget,:notes,:doNotEmail)
                           ON CONFLICT (erp_customer_id) DO UPDATE SET
                             name=EXCLUDED.name,phone=EXCLUDED.phone,email=EXCLUDED.email,
                             source=EXCLUDED.source,location=EXCLUDED.location,
                             erp_owner_id=EXCLUDED.erp_owner_id,
                             erp_updated_at=EXCLUDED.erp_updated_at,
                             erp_last_synced_at=now(),
                             erp_order_count=EXCLUDED.erp_order_count,
                             erp_total_spend_cents=EXCLUDED.erp_total_spend_cents,
                             erp_next_follow_up_at=EXCLUDED.erp_next_follow_up_at,
                             erp_budget_range=EXCLUDED.erp_budget_range,
                             erp_notes=CASE WHEN :includeNotes THEN EXCLUDED.erp_notes
                                           ELSE customers.erp_notes END,
                             do_not_email=EXCLUDED.do_not_email,updated_at=now()
                           """)
                           .param("name",name).param("phone",phone)
                           .param("email",text(row,"email",254))
                           .param("source",text(row,"heardAboutUs",100))
                           .param("location",text(row,"storeName",100))
                           .param("rid",remoteId).param("owner",ownerId)
                           .param("updatedAt",instant(text(row,"updatedAt",80)))
                           .param("orders",Math.max(0,row.path("orderCount").asInt(0)))
                           .param("spent",Math.max(0L,row.path("totalSpendCents").asLong(0L)))
                           .param("followUp",day(text(row,"nextFollowUpAt",20)))
                           .param("budget",text(row,"budgetRange",100))
                           .param("notes",includeNotes?text(row,"notes",3000):null)
                           .param("includeNotes",includeNotes)
                           .param("doNotEmail",row.path("doNotEmail").asBoolean(false))
                           .update();
                        if(exists) updated++; else inserted++;
                    } catch(org.springframework.dao.DataIntegrityViolationException conflict) {
                        // A phone may already exist on an unlinked local record: never auto-merge.
                        skipped++;
                    }
                }
                if((total>=0 && (long)page*thisPageSize>=total) || rows.size()==0 ||
                   (total<0 && rows.size()<thisPageSize)) {
                    complete=true; break;
                }
            }
            if(!complete) throw new IllegalStateException("ERP pagination exceeded the 50-page safety cap");
            db.sql("""
                UPDATE erp_sync_runs SET status='SUCCESS',finished_at=now(),
                  fetched_count=:fetched,imported_count=:inserted,
                  updated_count=:updated,skipped_count=:skipped WHERE id=:id
                """).param("id",runId).param("fetched",fetched)
                  .param("inserted",inserted).param("updated",updated)
                  .param("skipped",skipped).update();
            return Map.of("status","SUCCESS","fetched",fetched,
                "imported",inserted,"updated",updated,"skipped",skipped);
        } catch(Exception error) {
            if(runId!=null) db.sql("""
                UPDATE erp_sync_runs SET finished_at=now(),fetched_count=:fetched,
                  imported_count=:imported,updated_count=:updated,skipped_count=:skipped,
                  detail='Check server-side ERP connection and configuration'
                WHERE id=:id
                """).param("id",runId).param("fetched",fetched)
                  .param("imported",inserted).param("updated",updated)
                  .param("skipped",skipped).update();
            // Do not send tokens or upstream response bodies to the browser.
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY,
                "ERP sync failed; check authorised endpoint, credentials and server logs");
        } finally { lock.unlock(); }
    }

    private static Instant instant(String raw) {
        try { return raw==null?null:Instant.parse(raw); }
        catch(Exception bad) { return null; }
    }
    private static LocalDate day(String raw) {
        try { return raw==null?null:LocalDate.parse(raw); }
        catch(Exception bad) { return null; }
    }
}

@RestController
@RequestMapping("/api/erp")
class ErpSyncController {
    private final ErpSyncService service;
    ErpSyncController(ErpSyncService service) { this.service=service; }
    @GetMapping("/status")
    Map<String,Object> status() { return service.status(); }
    @PostMapping("/sync")
    Map<String,Object> sync() { return service.sync(); }
}
