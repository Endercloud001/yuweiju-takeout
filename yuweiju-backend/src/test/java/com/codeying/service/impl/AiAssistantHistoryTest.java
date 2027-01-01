package com.codeying.service.impl;

import com.codeying.controller.user.UserAiAssistantController;
import com.codeying.entity.AiAssistantMessage;
import com.codeying.entity.AiAssistantSession;
import com.codeying.entity.DishFlavor;
import com.codeying.handler.GlobalExceptionHandler;
import com.codeying.interceptor.JwtAuthInterceptor;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.math.BigDecimal;
import java.util.Date;
import java.util.List;

import static com.codeying.entity.AiAssistantMessage.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class AiAssistantHistoryTest {
    @Test
    void modelNameIsRecordedOnlyWhenOpeningANewSession() {
        f.service.openSession(1L);
        verify(f.sessions).insert(argThat((AiAssistantSession session) -> "fixture-model".equals(session.getModel())));
        f.session.setModel("historical");
        when(f.sessions.findOpenToday(eq(1L), any(), any())).thenReturn(f.session);
        f.service.openSession(1L);
        assertEquals("historical", f.session.getModel());
    }

    private final AiAssistantTestFixture f = new AiAssistantTestFixture();
    private final ObjectMapper json = new ObjectMapper();

    @Test void userPageKeepsOriginalMessagesAndLoadsCurrentCardsOnceInRecommendationOrder() throws Exception {
        var stopped = AiAssistantTestFixture.dish(60L, "停售");
        stopped.setStatus(0);
        f.catalog.add(stopped);
        f.catalog.get(1).setPrice(new BigDecimal("23.50"));
        var spice = new DishFlavor();
        spice.setDishId(23L);
        spice.setName("辣度");
        spice.setValue("微辣,免辣");
        when(f.flavors.listByDishes(anyList())).thenReturn(List.of(spice));
        String original = "{\"dishIds\":[23,60,28,404,23],\"dishNames\":[\"旧菜名\"]}";
        pageRows(message(47, SENDER_AI, "{\"dishIds\":[28]}"), message(46, SENDER_AI, original));

        JsonNode page = userPage(1L).path("data");
        assertEquals(List.of("46", "47"), page.findValuesAsText("id"));
        assertEquals("原文 46", page.get(0).path("content").asText());
        assertEquals(original, page.get(0).path("metadata").asText());
        var cards = page.get(0).path("dishes");
        assertEquals(List.of("23", "28"), cards.findValuesAsText("dishId"));
        assertEquals("凉拌三丝", cards.get(0).path("name").asText());
        assertEquals(23.5, cards.get(0).path("price").asDouble());
        assertEquals("免辣", cards.get(0).at("/flavorGroups/0/values/1").asText());
        assertEquals(List.of("28"), page.get(1).findValuesAsText("dishId"));
        verify(f.sessions).selectById(71L);
        verify(f.dishes).listOnSaleByIds(anyList());
        verify(f.flavors).listByDishes(anyList());
        verifyNoInteractions(f.model);
    }

    @Test void invalidMetadataAndNonAssistantTextDoNotTriggerMenuQueries() throws Exception {
        pageRows(message(47, SENDER_AI, "{"), message(46, SENDER_AI, "{\"dishIds\":28}"),
                message(45, SENDER_AI, "{\"dishIds\":[0,-1,28.1,\"28\",9223372036854775808]}"),
                message(44, SENDER_USER, "{\"dishIds\":[28]}"), message(43, SENDER_SYSTEM, "{\"dishIds\":[28]}"));
        var page = userPage(1L).path("data");
        assertEquals(5, page.size());
        assertTrue(page.findValues("dishes").isEmpty());
        verifyNoInteractions(f.dishes, f.flavors);
    }

    @Test void loginAndOwnershipAreCheckedBeforeReadingMessages() throws Exception {
        assertEquals("未登录", userPage(null).path("message").asText());
        verifyNoInteractions(f.sessions);
        var denied = userPage(2L);
        assertEquals(0, denied.path("code").asInt());
        assertEquals("无权限", denied.path("message").asText());
        verify(f.sessions).selectById(71L);
        verifyNoInteractions(f.messages, f.dishes);
    }

    @Test void previousDaySessionReturnsAnEmptyPageAfterOneRead() throws Exception {
        f.session.setCreateTime(new Date(0));
        var response = userPage(1L);
        assertEquals(1, response.path("code").asInt());
        assertEquals(json.createArrayNode(), response.path("data"));
        verify(f.sessions).selectById(71L);
        verifyNoInteractions(f.messages, f.dishes);
    }

    @Test void adminPageKeepsStoredMetadataWithoutLookingUpCards() {
        String metadata = "{\"dishIds\":[28]}";
        pageRows(message(47, SENDER_AI, metadata));
        JsonNode page = json.valueToTree(f.service.listMessages(71L, 48L, 5));
        assertEquals(metadata, page.get(0).path("metadata").asText());
        assertFalse(page.get(0).has("dishes"));
        verify(f.sessions).selectById(71L);
        verifyNoInteractions(f.dishes, f.flavors);
    }

    @ParameterizedTest
    @ValueSource(ints = {SENDER_USER, SENDER_SYSTEM})
    void sendReturnsBothGeneratedMessageIds(int sender) {
        when(f.messages.insert(any(AiAssistantMessage.class))).thenAnswer(call -> {
            AiAssistantMessage row = call.getArgument(0);
            row.setId(row.getSenderType() == SENDER_AI ? 88L : 76L);
            return 1;
        });
        var body = f.body(sender == SENDER_USER ? "推荐菜品" : "换一批");
        body.setSenderType(sender);
        JsonNode reply = json.valueToTree(f.service.sendMessage(1L, body));
        assertEquals(76L, reply.path("userMessageId").asLong());
        assertEquals(88L, reply.path("assistantMessageId").asLong());
        verify(f.messages, times(2)).insert(any(AiAssistantMessage.class));
    }

    private JsonNode userPage(Long userId) throws Exception {
        var request = get("/user/aiAssistant/message/list")
                .param("sessionId", "71").param("beforeId", "48").param("limit", "5");
        if (userId != null) request.requestAttr(JwtAuthInterceptor.ATTR_USER_ID, userId);
        var mvc = MockMvcBuilders.standaloneSetup(new UserAiAssistantController(f.service))
                .setControllerAdvice(new GlobalExceptionHandler(new MockEnvironment())).build();
        return json.readTree(mvc.perform(request).andExpect(status().isOk()).andReturn().getResponse().getContentAsByteArray());
    }

    private void pageRows(AiAssistantMessage... rows) {
        when(f.messages.listTodayBefore(eq(71L), eq(48L), eq(5), any(), any())).thenReturn(List.of(rows));
    }

    private static AiAssistantMessage message(long id, int sender, String metadata) {
        var row = new AiAssistantMessage();
        row.setId(id);
        row.setSessionId(71L);
        row.setSenderType(sender);
        row.setContent("原文 " + id);
        row.setMetadata(metadata);
        return row;
    }
}
