package com.symphora.crm;
import org.junit.jupiter.api.Test;
import org.springframework.web.client.RestClient;
import static org.junit.jupiter.api.Assertions.*;

class SmsControllerTest {
    @Test void testOnlyModeBlocksOrdinaryCustomers() {
        SmsController controller = new SmsController(null,"clicksend","api-user",
            "api-key","",true,"",RestClient.builder());
        assertTrue(controller.allowedForLiveTest("+61411111111"));
        assertTrue(controller.allowedForLiveTest("+61422222222"));
        assertFalse(controller.allowedForLiveTest("+61412345678"));
    }
    @Test void operatorTestPhoneIsAllowedButOtherPhoneNumbersAreNot() {
        SmsController controller = new SmsController(null,"clicksend","api-user",
            "api-key","",true,"0412345678",RestClient.builder());
        assertTrue(controller.allowedForLiveTest("+61412345678"));
        assertFalse(controller.allowedForLiveTest("+61488888888"));
    }
    @Test void redactedConnectionStatus() {
        SmsController controller = new SmsController(null,"preview","",
            "","",true,"",RestClient.builder());
        var connection = controller.connection();
        assertEquals(false,connection.get("configured"));
        assertEquals("preview",connection.get("mode"));
        assertEquals(true,connection.get("testOnly"));
        assertFalse(connection.containsKey("apiKey"));
    }
}
