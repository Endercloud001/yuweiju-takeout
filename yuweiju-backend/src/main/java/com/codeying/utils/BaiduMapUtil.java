package com.codeying.utils;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;

import java.math.BigDecimal;
import java.net.URI;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;

/** 解析门店和收货地址，校验驾车距离并计算配送分钟数。 */
@Component
public class BaiduMapUtil {
    private static final String GEOCODING_URL = "https://api.map.baidu.com/geocoding/v3/";
    private static final String DIRECTION_URL = "https://api.map.baidu.com/directionlite/v1/driving";
    private static final int MAX_DELIVERY_DISTANCE_METERS = 50_000;

    private final RestTemplate restTemplate;
    private final ObjectMapper objectMapper = new ObjectMapper();

    public BaiduMapUtil() {
        var factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(2_000);
        factory.setReadTimeout(3_000);
        restTemplate = new RestTemplate(factory);
    }

    public int checkAndGetDrivingMinutes(String shopAddress, String userAddress, String ak) {
        if (!StringUtils.hasText(shopAddress) || !StringUtils.hasText(userAddress) || !StringUtils.hasText(ak)) {
            throw new IllegalStateException("服务未配置");
        }
        String origin = geocoding(shopAddress, ak);
        String destination = geocoding(userAddress, ak);
        URI uri = URI.create(DIRECTION_URL + "?origin=" + encode(origin)
                + "&destination=" + encode(destination) + "&ak=" + encode(ak));
        JsonNode route = result(uri, "路线规划失败，请稍后重试").path("routes").path(0);
        if (!route.isObject()) throw new IllegalStateException("未找到可用驾车路线，请检查地址是否可达");

        double meters = number(route.path("distance"), 0, Integer.MAX_VALUE);
        double seconds = number(route.path("duration"), 0, Integer.MAX_VALUE);
        if (meters > MAX_DELIVERY_DISTANCE_METERS) {
            String kilometers = BigDecimal.valueOf(meters).movePointLeft(3).stripTrailingZeros().toPlainString();
            throw new IllegalStateException("超出配送范围，配送距离为 " + kilometers + " 公里，最远仅支持 50 公里配送");
        }
        return (int) Math.ceil(seconds / 60);
    }

    private String geocoding(String address, String ak) {
        URI uri = URI.create(GEOCODING_URL + "?address=" + encode(address) + "&output=json&ak=" + encode(ak));
        JsonNode location = result(uri, "地址解析失败，请检查收货地址").path("location");
        return number(location.path("lat"), -90, 90) + "," + number(location.path("lng"), -180, 180);
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8);
    }

    private JsonNode result(URI uri, String failure) {
        try {
            String body = restTemplate.getForObject(uri, String.class);
            if (!StringUtils.hasText(body)) throw new IllegalStateException(failure);
            JsonNode root = objectMapper.readTree(body);
            JsonNode status = root.path("status");
            if (!status.isNumber() || status.doubleValue() != 0) throw new IllegalStateException(failure);
            return root.path("result");
        } catch (RestClientException | JsonProcessingException e) {
            throw new IllegalStateException("暂时无法估算配送时间，请稍后重试", e);
        }
    }

    // 地图可能返回数字字符串。缺字段或无法解析时不能按零米、零秒计。
    private static double number(JsonNode value, int min, int max) {
        String message = "配送信息无效，请稍后重试";
        try {
            double n = new BigDecimal(value.asText().trim()).doubleValue();
            if (n < min || n > max) throw new IllegalStateException(message);
            return n;
        } catch (NumberFormatException e) {
            throw new IllegalStateException(message, e);
        }
    }
}
