package com.symphora.crm;

import org.junit.jupiter.api.Test;
import org.springframework.web.client.RestClient;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.http.MediaType;
import org.springframework.http.HttpMethod;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.*;
import static org.springframework.test.web.client.response.MockRestResponseCreators.*;
import static org.junit.jupiter.api.Assertions.*;

class SmsConnectionTest {
    @Test void checksCredentialsUsingOnlyClickSendNonDeliveringTestNumber() {
        RestClient.Builder builder=RestClient.builder();
        MockRestServiceServer server=MockRestServiceServer.bindTo(builder).build();
        server.expect(requestTo("https://rest.clicksend.com/v3/sms/send"))
            .andExpect(method(HttpMethod.POST))
            .andExpect(jsonPath("$.messages[0].to").value("+61411111111"))
            .andExpect(jsonPath("$.messages[0].body").exists())
            .andRespond(withSuccess(
                "{\"response_code\":\"SUCCESS\",\"data\":{\"queued_count\":1}}",
                MediaType.APPLICATION_JSON));
        SmsController controller=new SmsController(null,"preview",
            "fictional-username","fictional-key","",true,"",builder);
        var result=controller.testConnection();
        assertEquals("PASS",result.get("result"));
        assertEquals(false,result.get("delivered"));
        assertEquals(false,result.get("charged"));
        assertNotNull(controller.connection().get("lastTestSuccessAt"));
        server.verify();
    }
}
