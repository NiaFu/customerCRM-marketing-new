package com.symphora.crm;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
class ErpSyncServiceTest {
    private final ObjectMapper mapper=new ObjectMapper();
    @Test void checksBothPrimaryAndSharedOwners() throws Exception {
        var record=mapper.readTree("{\"ownerSalesId\":\"other\",\"owners\":[{\"id\":\"mine\"}]}");
        assertTrue(ErpSyncService.assignedTo(record,"mine"));
        assertTrue(ErpSyncService.assignedTo(record,"other"));
        assertFalse(ErpSyncService.assignedTo(record,"stranger"));
        assertFalse(ErpSyncService.assignedTo(record,""));
    }
}
