package com.codeying.utils;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.http.MediaType;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.anything;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class BaiduMapUtilTest {
    private final BaiduMapUtil map = new BaiduMapUtil();
    private final MockRestServiceServer server = MockRestServiceServer.bindTo(
            (RestTemplate) ReflectionTestUtils.getField(map, "restTemplate")).build();

    @AfterEach
    void verifyRequests() {
        server.verify();
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', textBlock = """
            {"distance":50000,"duration":61} | 2
            {"distance":"120","duration":"60"} | 1
            {"distance":0,"duration":0} | 0
            """)
    void acceptsInRangeRoutesAndRoundsMinutesUp(String route, int minutes) {
        mockRoute(route);
        assertEquals(minutes, drivingMinutes());
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', textBlock = """
            {"distance":1}
            {"duration":60}
            {"distance":"bad","duration":60}
            {"distance":1,"duration":"bad"}
            {"distance":-1,"duration":60}
            {"distance":1,"duration":-1}
            {"distance":"NaN","duration":60}
            {"distance":1,"duration":"Infinity"}
            {"distance":1,"duration":2147483648}
            {"distance":50001,"duration":60}
            """)
    void rejectsInvalidOrOutOfRangeRoutes(String route) {
        mockRoute(route);
        assertThrows(IllegalStateException.class, this::drivingMinutes);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', textBlock = """
            {"lat":91,"lng":0}
            {"lat":-91,"lng":0}
            {"lat":0,"lng":181}
            {"lat":0,"lng":-181}
            {"lat":"NaN","lng":0}
            {"lat":0}
            """)
    void rejectsInvalidCoordinatesBeforeRequestingRoute(String location) {
        reply("\"location\":" + location);
        assertThrows(IllegalStateException.class, this::drivingMinutes);
    }

    private int drivingMinutes() {
        return map.checkAndGetDrivingMinutes("门店", "收货点", "test");
    }

    private void mockRoute(String route) {
        reply("\"location\":{\"lat\":0,\"lng\":0}");
        reply("\"location\":{\"lat\":\"31.2\",\"lng\":\"121.5\"}");
        reply("\"routes\":[" + route + "]");
    }

    private void reply(String result) {
        String json = "{\"status\":0,\"result\":{" + result + "}}";
        server.expect(anything()).andRespond(withSuccess(json, MediaType.APPLICATION_JSON));
    }
}
