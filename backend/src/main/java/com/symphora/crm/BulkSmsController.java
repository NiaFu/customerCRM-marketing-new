package com.symphora.crm;

import com.symphora.crm.ApiTypes.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

record BulkSmsInput(
    @NotNull @Size(min=1,max=25) List<@NotNull Long> customerIds,
    @NotBlank @Size(max=800) String body,
    @NotNull UUID batchId,
    boolean confirmed
) {}

@RestController
@RequestMapping("/api/sms")
class BulkSmsController {
    private final CrmStore store;
    private final SmsController single;
    private final String mode;
    private final boolean enabled;
    BulkSmsController(CrmStore store,SmsController single,
       @Value("${SMS_MODE:preview}") String mode,
       @Value("${BULK_SMS_ENABLED:false}") boolean enabled) {
       this.store=store; this.single=single; this.mode=mode; this.enabled=enabled;
    }

    @PostMapping("/bulk")
    public synchronized Map<String,Object> bulk(@Valid @RequestBody BulkSmsInput input) {
        if(!input.confirmed()) throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
            "Bulk messaging requires explicit confirmation");
        if(!"preview".equals(mode) && !enabled) {
            throw new ResponseStatusException(HttpStatus.CONFLICT,
                "Bulk SMS live sending is disabled. Enable it only after approved compliance review.");
        }
        if(new HashSet<>(input.customerIds()).size()!=input.customerIds().size())
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,"Duplicate recipient ID");
        String body=input.body().trim();
        // Prevalidate every recipient before writing a single preview or queuing real messages.
        for(Long id:input.customerIds()) {
            Customer c=store.customer(id);
            if(!c.marketingConsent() || c.optedOut()) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Bulk SMS includes a recipient without verified marketing consent or with an opt-out");
            }
            if(!"preview".equals(mode) && !single.allowedForLiveTest(c.phone())) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                    "Test-only mode blocks this bulk SMS recipient");
            }
        }
        var statuses=new ArrayList<Map<String,Object>>();
        for(Long id:input.customerIds()) {
            UUID requestId=UUID.nameUUIDFromBytes(
                (input.batchId()+":"+id).getBytes(StandardCharsets.UTF_8));
            Sms result=single.send(new SmsInput(id,body,"MARKETING",requestId,true));
            statuses.add(Map.of("customerId",id,"status",result.status(),"smsId",result.id()));
        }
        return Map.of("mode",mode,"count",statuses.size(),"messages",statuses);
    }
}
