package com.codeying.service.impl;

import com.codeying.entity.*;
import com.codeying.exception.BusinessException;
import com.codeying.vo.common.ai_assistant.AiAssistantSendReplyVO;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;

import java.util.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class AiAssistantRecommendationTest {
    @ParameterizedTest @ValueSource(ints = {1, 3})
    void overlongMessagesNeverReachTheModelOrStorage(int senderType) {
        var f = new AiAssistantTestFixture();
        var input = f.body("推荐" + "字".repeat(1999));
        input.setSenderType(senderType);
        assertThrows(BusinessException.class, () -> f.service.sendMessage(1L, input));
        verifyNoInteractions(f.messages, f.model, f.observation);
    }

    @Test void menuChangeAlsoRemovesOldPricesFromNewMessageText() {
        var f = new AiAssistantTestFixture();
        when(f.model.chat(anyString(), anyString())).thenAnswer(call -> {
            f.catalog.get(0).setPrice(new java.math.BigDecimal("23"));
            return AiAssistantTestFixture.valid("28").replace("为您推荐菜品。", "这道菜只需10元。");
        });
        var reply = f.send("推荐一道菜");
        assertFalse(reply.getReply().contains("10元"));
        assertEquals(23, reply.getDishes().get(0).getPrice().intValueExact());
    }

    @Test void dayRolloverDuringTheFinalMenuReadWritesNeitherMessage() {
        var f = new AiAssistantTestFixture();
        when(f.dishes.listOnSaleForReply(anyList())).thenAnswer(call -> {
            f.session.setCreateTime(new Date(0));
            return f.catalog;
        });
        assertThrows(BusinessException.class, () -> f.send("推荐菜品"));
        verifyNoInteractions(f.messages, f.observation);
    }

    @ParameterizedTest @ValueSource(strings = {"推荐清淡菜，送往合成路96号，3栋201室", "我在等，送到合成路96号，3栋201室"})
    void deliveryDetailsAreOmittedFromRecommendationAndClassification(String text) {
        var f = new AiAssistantTestFixture();
        f.send(text);
        verify(f.model).chat(anyString(), argThat(input -> !input.contains("合成路") && !input.contains("201室")));
    }

    @ParameterizedTest
    @ValueSource(strings = {"我住测试市示例区合成路96号3栋201室", "合成路96号，3栋201室", "(010) 12345678", "（020）87654321"})
    void hidesStreetNumbersAndLandlinesWithoutRemovingMealPreferences(String detail) {
        var f = new AiAssistantTestFixture();
        String preference = "推荐2人份清淡菜，预算80元，";
        String input = preference + detail;
        f.send(input);
        verify(f.model).chat(anyString(), eq(preference + "[已隐藏]"));
        verify(f.messages).insert(argThat((AiAssistantMessage m) -> input.equals(m.getContent())));
    }

    @Test void merchantTextIsRedactedOnlyForTheModel() {
        var f = new AiAssistantTestFixture();
        var dish = f.catalog.get(0);
        dish.setName("叉烧 13800000000");
        dish.setDescription("200克，https://example.invalid/dish.jpg");
        var category = new Category();
        category.setId(dish.getCategoryId());
        category.setName("测试市示例区合成路96号");
        when(f.categories.selectBatchIds(anyList())).thenReturn(List.of(category));
        when(f.flavors.listByDishes(anyList())).thenReturn(List.of(flavor(28, "辣度", "微辣,咨询(010) 12345678")));

        var reply = f.send("推荐菜品");
        var system = ArgumentCaptor.forClass(String.class);
        verify(f.model).chat(system.capture(), eq("推荐菜品"));
        String prompt = system.getValue();
        assertTrue(prompt.contains("叉烧") && prompt.contains("200克") && prompt.contains("微辣"));
        for (String hidden : List.of("13800000000", "example.invalid", "合成路", "12345678")) {
            assertFalse(prompt.contains(hidden));
        }
        assertEquals(dish.getName(), reply.getDishes().get(0).getName());
        assertEquals(List.of("微辣", "咨询(010) 12345678"), reply.getDishes().get(0).getFlavors());
    }

    @Test void modelGetsOneUserMessageAndNoMenuImagesOrDeliveryDetails() {
        var f = new AiAssistantTestFixture();
        var address = new AddressBook();
        address.setCityName("测试市");
        address.setDetail("合成路96号");
        address.setPhone("13800000000");
        when(f.addresses.findDefaultByUser(1L)).thenReturn(address);
        String image = "https://example.invalid/dish.png";
        f.catalog.get(0).setImage(image);
        String input = "推荐一道清淡的菜给测试顾客";
        var reply = f.send(input);
        var system = ArgumentCaptor.forClass(String.class);
        verify(f.model).chat(system.capture(), eq(input));
        assertFalse(system.getValue().contains(input));
        assertFalse(system.getValue().contains(image));
        assertFalse(system.getValue().contains(address.getPhone()));
        assertFalse(system.getValue().contains(address.getDetail()));
        verify(f.weather, never()).getWeatherSummary(contains(address.getDetail()));
        assertEquals(image, reply.getDishes().get(0).getImageUrl());
    }

    @Test void customerContactDetailsStayInTheLocalConversation() {
        var f = new AiAssistantTestFixture();
        String input = "推荐一份清淡的菜，送到合成路96号，13800000000，https://example.invalid/a.jpg";
        f.send(input);
        var user = ArgumentCaptor.forClass(String.class);
        verify(f.model).chat(anyString(), user.capture());
        assertTrue(user.getValue().contains("推荐一份清淡的菜"));
        assertFalse(user.getValue().contains("合成路96号"));
        assertFalse(user.getValue().contains("13800000000"));
        assertFalse(user.getValue().contains("example.invalid"));
        verify(f.messages).insert(argThat((AiAssistantMessage m) -> input.equals(m.getContent())));
    }

    static void retry(AiAssistantSendReplyVO reply) {
        assertTrue(reply.getReply().contains("重试")); assertTrue(reply.getDishes().isEmpty());
        assertNull(reply.getAction()); assertNull(reply.getPayload());
    }
    @Test void legitimateFencedJsonUsesServerCardsAndDeduplicatesInOrder() {
        var f = new AiAssistantTestFixture();
        when(f.model.chat(anyString(), anyString())).thenReturn("```json\n" + AiAssistantTestFixture.valid("23,28,23").replace("\"dishId\":23", "\"dishId\":23,\"name\":\"untrusted\",\"price\":0") + "\n```");
        var reply = f.send("推荐菜品");
        assertEquals(List.of(23L,28L), reply.getDishes().stream().map(d -> d.getDishId()).toList());
        assertEquals("凉拌三丝", reply.getDishes().get(0).getName());
        assertEquals(java.math.BigDecimal.TEN, reply.getDishes().get(0).getPrice());
        assertEquals("/server/image.png", reply.getDishes().get(0).getImageUrl());
        assertEquals("suggest_dish", reply.getAction());
    }
    @Test void cardsKeepMenuGroupsWhileModelAndOldClientsGetDistinctOptions() throws Exception {
        var f = new AiAssistantTestFixture();
        when(f.flavors.listByDishes(anyList())).thenReturn(List.of(
                flavor(28, "辣度", " [\"正常\", \"免辣\"] "),
                flavor(23, "酸甜度", "微酸微甜, 酸多甜少"),
                flavor(28, "空组", "[]"),
                flavor(28, "葱花香菜", "正常, ,都不加")));
        var cards = f.send("推荐菜品").getDishes();
        var json = new ObjectMapper();
        var response = json.valueToTree(cards);
        assertEquals(json.readTree("""
                [{"name":"辣度","values":["正常","免辣"]},{"name":"葱花香菜","values":["正常","都不加"]}]
                """), response.get(0).path("flavorGroups"));
        assertEquals(json.readTree("""
                [{"name":"酸甜度","values":["微酸微甜","酸多甜少"]}]
                """), response.get(1).path("flavorGroups"));
        assertEquals(List.of("正常", "免辣", "都不加"), cards.get(0).getFlavors());
        verify(f.model).chat(argThat(prompt -> prompt.contains("免辣") && !prompt.contains("flavorGroups")), anyString());
    }
    @Test void missingAndEmptyFlavorRowsDoNotCreateSelectors() {
        var f = new AiAssistantTestFixture();
        when(f.flavors.listByDishes(anyList())).thenReturn(List.of(
                flavor(28, "辣度", "[null,\" \"]"), flavor(28, "忌口", " ")));
        var cards = f.send("推荐菜品").getDishes();
        assertEquals(2, cards.size());
        var json = new ObjectMapper();
        for (var card : cards) {
            assertEquals(List.of(), card.getFlavors());
            assertEquals(json.createArrayNode(), json.valueToTree(card).path("flavorGroups"));
        }
    }
    private static DishFlavor flavor(long dishId, String name, String value) {
        var flavor = new DishFlavor();
        flavor.setDishId(dishId);
        flavor.setName(name);
        flavor.setValue(value);
        return flavor;
    }
    @ParameterizedTest
    @ValueSource(strings = {"not json", "{}", "[]", "{\"reply\":1}",
            "{\"reply\":\"ok\",\"dishes\":[],\"action\":\"suggest_dish\",\"payload\":null}",
            "{\"reply\":\"ok\",\"dishes\":[{\"dishId\":28}],\"action\":\"cart_manage\",\"payload\":null}",
            "{\"reply\":\"ok\",\"dishes\":[{\"dishId\":28}],\"action\":\"suggest_dish\",\"payload\":{}}",
            "{\"reply\":\"\",\"dishes\":[{\"dishId\":28}],\"action\":\"suggest_dish\",\"payload\":null}"})
    void malformedFieldsNeverFillCandidates(String content) throws Exception {
        var f = new AiAssistantTestFixture(); when(f.model.chat(anyString(), anyString())).thenReturn(content);
        retry(f.send("推荐菜品"));
        var captured = ArgumentCaptor.forClass(AiAssistantMessage.class); verify(f.messages,times(2)).insert(captured.capture());
        var stored = captured.getAllValues().get(1); var meta = new ObjectMapper().readTree(stored.getMetadata());
        assertEquals(0, meta.path("dishCount").intValue()); assertTrue(meta.path("dishIds").isEmpty()); assertTrue(meta.path("action").isNull());
        assertFalse(stored.getContent().contains("蜜汁叉烧"));
        verify(f.sessions).updateReplyState(eq(71L),eq(1L),anyString(),isNull(),any());
    }
    @ParameterizedTest @ValueSource(strings = {"999", "28,999", "28.0", "28.7", "\"28\"", "true", "null", "-28", "0", "9223372036854775808", ""})
    void invalidChoicesRejectWholeRecommendation(String ids) {
        var f = new AiAssistantTestFixture(); when(f.model.chat(anyString(), anyString())).thenReturn(AiAssistantTestFixture.valid(ids));
        retry(f.send("推荐菜品"));
    }
    @Test void oversizedPersistedReplyIsRetryRatherThanSqlFailure() {
        var f = new AiAssistantTestFixture();
        when(f.model.chat(anyString(), anyString())).thenReturn(AiAssistantTestFixture.valid("28").replace("为您推荐菜品。", "字".repeat(2001)));
        retry(f.send("推荐菜品"));
        retry(f.send("一键推荐"));
    }
    @Test void legitimateUnicodeReplyFitsActualCharacterColumn() {
        var f = new AiAssistantTestFixture();
        when(f.model.chat(anyString(), anyString())).thenReturn(AiAssistantTestFixture.valid("28").replace("为您推荐菜品。", "🍜".repeat(1001)));
        assertFalse(f.send("推荐菜品").getDishes().isEmpty());
    }
    @Test void validatesAllSelectionsBeforeOneDishLimit() {
        var f = new AiAssistantTestFixture(); when(f.model.chat(anyString(), anyString())).thenReturn(AiAssistantTestFixture.valid("28,999"));
        retry(f.send("推荐一道菜"));
    }
    @Test void pricesAndNamesComeFromTheLastMenuReadInModelOrder() {
        var f = new AiAssistantTestFixture();
        when(f.model.chat(anyString(), anyString())).thenAnswer(call -> {
            Dish edited = AiAssistantTestFixture.dish(28L, "新菜名");
            edited.setPrice(new java.math.BigDecimal("23.00"));
            edited.setImage("/menu/new.png");
            f.catalog.set(0, edited);
            return AiAssistantTestFixture.valid("23,28");
        });
        var cards = f.send("推荐菜品").getDishes();
        assertEquals(List.of(23L, 28L), cards.stream().map(d -> d.getDishId()).toList());
        assertEquals("新菜名", cards.get(1).getName());
        assertEquals(new java.math.BigDecimal("23.00"), cards.get(1).getPrice());
        assertEquals("/menu/new.png", cards.get(1).getImageUrl());
        verify(f.dishes).listOnSaleForReply(List.of(23L, 28L));
    }

    @Test void removalRejectsTheEntireSelectionBeforeLimitingToOneDish() {
        var f = new AiAssistantTestFixture();
        when(f.model.chat(anyString(), anyString())).thenAnswer(call -> {
            f.catalog.remove(1);
            return AiAssistantTestFixture.valid("28,23");
        });
        retry(f.send("只推荐一道菜"));
    }

    @Test void failedSecondInsertDoesNotPublishASuccessfulReply() {
        var f = new AiAssistantTestFixture();
        when(f.messages.insert(any(AiAssistantMessage.class))).thenReturn(1, 0);
        assertThrows(BusinessException.class, () -> f.send("推荐一道菜"));
        verifyNoInteractions(f.observation);
    }

    @Test void stoppedDuringModelCallRejectsWholeReply() {
        var f = new AiAssistantTestFixture(); when(f.model.chat(anyString(), anyString())).thenAnswer(call -> {
            f.catalog.get(1).setStatus(0); return AiAssistantTestFixture.valid("28,23");
        });
        retry(f.send("推荐菜品"));
    }
    @Test void noOnSaleCandidatesTellsTruthWithoutCallingModel() {
        var f = new AiAssistantTestFixture(); f.catalog.clear(); var reply=f.send("推荐菜品");
        assertTrue(reply.getReply().contains("没有可推荐")); assertTrue(reply.getDishes().isEmpty()); assertNull(reply.getAction()); verifyNoInteractions(f.model);
    }
    @Test void noHistoryOneKeyKeepsOrdinaryRecommendationButTellsTruth() {
        var f = new AiAssistantTestFixture(); var reply=f.send("一键推荐");
        assertFalse(reply.getDishes().isEmpty()); assertTrue(reply.getReply().contains("暂无足够可用的历史偏好"));
    }
    @Test void weatherNullOrFailureDoesNotBlockValidRecommendation() {
        var f = new AiAssistantTestFixture(); var a = new AddressBook(); a.setCityName("fixture-city"); a.setDetail("fixture-detail");
        when(f.addresses.findDefaultByUser(1L)).thenReturn(a);
        assertFalse(f.send("推荐菜品").getDishes().isEmpty());
        when(f.weather.getWeatherSummary(anyString())).thenThrow(new IllegalStateException("private detail"));
        assertFalse(f.send("推荐菜品").getDishes().isEmpty());
    }
    @ParameterizedTest @ValueSource(strings={"garbage", "{\"intent\":\"recommend_dish\",\"confidence\":\"1\"}", "{\"intent\":\"unknown\",\"confidence\":1}","{\"intent\":\"recommend_dish\",\"confidence\":2}"})
    void invalidIntentDoesNotInvokeRecommendation(String output) {
        var f = new AiAssistantTestFixture(); when(f.model.chat(anyString(),anyString())).thenReturn(output);
        retry(f.send("随便聊点别的")); verify(f.model,times(1)).chat(anyString(),anyString()); verifyNoInteractions(f.dishes);
    }
    @Test void intentTransportFailureIsFriendlyRetry() {
        var f = new AiAssistantTestFixture(); when(f.model.chat(anyString(),anyString())).thenThrow(new IllegalStateException("fixture"));
        retry(f.send("随便聊点别的")); verify(f.model,times(1)).chat(anyString(),anyString());
    }
    @Test void ownerAndManualBoundariesRemainAtReusableService() {
        var f = new AiAssistantTestFixture(); retry(f.service.sendMessage(2L,f.body("推荐菜品")));
        assertThrows(BusinessException.class,()->f.service.listUserMessages(2L,71L,null,50));
        assertThrows(BusinessException.class,()->f.service.listUserMessages(null,71L,null,50));
        assertThrows(BusinessException.class,()->f.service.listUserMessages(1L,999L,null,50));
        assertFalse(f.service.isUserSession(2L,71L)); verifyNoInteractions(f.messages,f.model);
        var guide=f.send("人工客服"); assertTrue(guide.getReply().contains("客服消息")); assertTrue(guide.getDishes().isEmpty()); assertNull(guide.getAction()); verifyNoInteractions(f.model);
    }
    @Test void closedOldOrSpoofedSenderCannotWriteOrInvokeModel() {
        var f = new AiAssistantTestFixture(); f.session.setStatus(2); retry(f.send("推荐菜品"));
        f.session.setStatus(1); f.session.setCreateTime(new Date(0)); retry(f.send("推荐菜品"));
        f.session.setCreateTime(new Date()); var body=f.body("推荐菜品"); body.setSenderType(2); retry(f.service.sendMessage(1L,body));
        verifyNoInteractions(f.messages,f.model);
    }
}
