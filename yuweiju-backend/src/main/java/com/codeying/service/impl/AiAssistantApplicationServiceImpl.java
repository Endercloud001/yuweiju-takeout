package com.codeying.service.impl;

import com.codeying.dto.common.ai_assistant.AiAssistantMessageSendDTO;
import com.codeying.entity.AddressBook;
import com.codeying.entity.AiAssistantMessage;
import com.codeying.entity.AiAssistantSession;
import com.codeying.entity.Category;
import com.codeying.entity.Dish;
import com.codeying.entity.DishFlavor;
import com.codeying.entity.OrderDetail;
import com.codeying.entity.Orders;
import com.codeying.entity.User;
import com.codeying.exception.BusinessException;
import com.codeying.mapper.AddressBookMapper;
import com.codeying.service.AiAssistantApplicationService;
import com.codeying.mapper.AiAssistantMessageMapper;
import com.codeying.mapper.AiAssistantSessionMapper;
import com.codeying.properties.AiChatOptions;
import com.codeying.service.AiModelService;
import com.codeying.service.AiWeatherService;
import com.codeying.service.AnalysisApplicationService;
import com.codeying.service.AnalysisObservationService;
import com.codeying.mapper.CategoryMapper;
import com.codeying.mapper.DishFlavorMapper;
import com.codeying.mapper.DishMapper;
import com.codeying.mapper.OrderDetailMapper;
import com.codeying.mapper.OrdersMapper;
import com.codeying.mapper.UserMapper;
import com.codeying.vo.admin.analysis.DishHeatPredictionVO;
import com.codeying.vo.admin.ai_assistant.AiAssistantSessionSummaryVO;
import com.codeying.vo.common.ai_assistant.AiAssistantDishCardVO;
import com.codeying.vo.common.ai_assistant.AiAssistantDishCardVO.FlavorGroup;
import com.codeying.vo.common.ai_assistant.AiAssistantMessageVO;
import com.codeying.vo.common.ai_assistant.AiAssistantSendReplyVO;
import com.codeying.vo.user.ai_assistant.AiAssistantSessionVO;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * AI 智能助手应用服务实现，负责会话、推荐与消息编排。
 *
 * @author Endercloud
 */
@Service
public class AiAssistantApplicationServiceImpl implements AiAssistantApplicationService {
/**
 * LoggerFactory.getLogger
 * @return 
 */

    private static final Logger log = LoggerFactory.getLogger(AiAssistantApplicationServiceImpl.class);
/**
 * ZoneId.of
 * @return 
 */
    private static final ZoneId APP_ZONE = ZoneId.of("Asia/Shanghai");
    private static final int DEFAULT_LIMIT = 50;
    private static final int MAX_LIMIT = 200;
    private static final int CANDIDATE_LIMIT = 10;
    private static final int MESSAGE_LIMIT = 2000;
    private static final String BUSY_REPLY = "当前较繁忙，请稍后重试。";
    private static final int DISH_QUERY_LIMIT = 200;
    private static final String ACTION_SUGGEST_DISH = "suggest_dish";
    private static final Pattern CONTACT_IN_TEXT = Pattern.compile(
            "(?i)https?://[^\\s，。；]+|(?<!\\d)(?:\\+?86[- ]?)?1[3-9]\\d[- ]?\\d{4}[- ]?\\d{4}(?!\\d)"
                    + "|(?<!\\d)(?:0\\d{2,3}|[（(]0\\d{2,3}[）)])[- ]?\\d{7,8}(?!\\d)"
                    + "|\\p{IsHan}{1,48}(?:路|街|巷|弄|道|小区|花园)(?:[，, ]*\\d+ *(?:号院?|栋|幢|楼|单元|室)){1,6}"
                    + "|(?:送到|送至|送往|收货地址|地址[：:])[^。！？；;\\n]+");
/**
 * Pattern.compile
 * @return 
 */
    private static final Pattern REJECT_DISH_PATTERN = Pattern.compile("\\[(.+?)]");
/**
 * Pattern.compile
 * @return 
 */
    private static final Pattern TEMP_PATTERN = Pattern.compile("(-?\\d+)\\s*[°度]?\\s*c", Pattern.CASE_INSENSITIVE);
/**
 * Pattern.compile
 * @return 
 */
    private static final Pattern FALLBACK_TEMP_PATTERN = Pattern.compile("(-?\\d+)");
/**
 * Pattern.compile
 * @return 
 */
    private static final Pattern SINGLE_DISH_REQUEST_PATTERN = Pattern.compile("(一道|一个|1道|1个|一份|一个菜)");
/**
 * Pattern.compile
 * @return 
 */
    private static final Pattern NONE_STYLE_REPLY_PATTERN = Pattern.compile("(没有|暂无|不含).*(口味|风味|菜系)");
/**
 * Pattern.compile
 * @return 
 */
    private static final Pattern MULTI_DISH_REPLY_PATTERN = Pattern.compile("(几道|几款|多道|多个|以下菜品)");
    private static final String INTENT_UNAVAILABLE = "unavailable";
    private static final String INTENT_RECOMMEND = "recommend_dish";
    private static final String INTENT_ONE_KEY = "one_key_recommend";
    private static final String INTENT_ORDER_QUERY = "order_query";
    private static final String INTENT_ORDER_REMIND = "order_remind";
    private static final String INTENT_ORDER_CANCEL = "order_cancel";
    private static final String INTENT_MANUAL_SERVICE = "manual_service";
    private static final String INTENT_ADDRESS_BOOK = "address_book_manage";
    private static final String INTENT_CART = "cart_manage";
    private static final String INTENT_OUT_OF_SCOPE = "out_of_scope";
    private static final Set<String> ALLOWED_INTENTS = Set.of(
            INTENT_RECOMMEND,
            INTENT_ONE_KEY,
            INTENT_ORDER_QUERY,
            INTENT_ORDER_REMIND,
            INTENT_ORDER_CANCEL,
            INTENT_MANUAL_SERVICE,
            INTENT_ADDRESS_BOOK,
            INTENT_CART,
            INTENT_OUT_OF_SCOPE
    );
    private static final double INTENT_CONFIDENCE_THRESHOLD = 0.70D;

    private final AiAssistantSessionMapper sessionMapper;
    private final AiAssistantMessageMapper messageMapper;
    private final CategoryMapper categoryMapper;
    private final DishMapper dishMapper;
    private final DishFlavorMapper dishFlavorMapper;
    private final AddressBookMapper addressBookMapper;
    private final OrdersMapper ordersMapper;
    private final OrderDetailMapper orderDetailMapper;
    private final UserMapper userMapper;
    private final AiWeatherService aiWeatherService;
    private final AnalysisApplicationService analysisApplicationService;
    private final AnalysisObservationService analysisObservationService;
    private final AiModelService aiModelService;
    private final AiChatOptions chatOptions;
    private final TransactionTemplate transactions;
    private final ObjectMapper objectMapper;

    public AiAssistantApplicationServiceImpl(
            AiAssistantSessionMapper sessionMapper,
            AiAssistantMessageMapper messageMapper,
            CategoryMapper categoryMapper,
            DishMapper dishMapper,
            DishFlavorMapper dishFlavorMapper,
            AddressBookMapper addressBookMapper,
            OrdersMapper ordersMapper,
            OrderDetailMapper orderDetailMapper,
            UserMapper userMapper,
            AiWeatherService aiWeatherService,
            AnalysisApplicationService analysisApplicationService,
            AnalysisObservationService analysisObservationService,
            AiModelService aiModelService,
            AiChatOptions chatOptions,
            PlatformTransactionManager transactionManager,
            ObjectMapper objectMapper
    ) {
        this.sessionMapper = sessionMapper;
        this.messageMapper = messageMapper;
        this.categoryMapper = categoryMapper;
        this.dishMapper = dishMapper;
        this.dishFlavorMapper = dishFlavorMapper;
        this.addressBookMapper = addressBookMapper;
        this.ordersMapper = ordersMapper;
        this.orderDetailMapper = orderDetailMapper;
        this.userMapper = userMapper;
        this.aiWeatherService = aiWeatherService;
        this.analysisApplicationService = analysisApplicationService;
        this.analysisObservationService = analysisObservationService;
        this.aiModelService = aiModelService;
        this.chatOptions = chatOptions;
        this.transactions = new TransactionTemplate(transactionManager);
        this.objectMapper = objectMapper;
    }

    @Override
    @Transactional
    public AiAssistantSessionVO openSession(Long userId) {
        if (userId == null) {
            return null;
        }
        Date dayStart = todayStart();
        Date nextDayStart = tomorrowStart();
        AiAssistantSession existing = sessionMapper.findOpenToday(userId, dayStart, nextDayStart);
        if (existing != null) {
            return toSessionVO(existing);
        }
        Date now = new Date();
        AiAssistantSession session = new AiAssistantSession();
        session.setUserId(userId);
        session.setStatus(AiAssistantSession.STATUS_OPEN);
        session.setModel(chatOptions.model());
        session.setCreateTime(now);
        session.setUpdateTime(now);
        sessionMapper.insert(session);
        return toSessionVO(session);
    }

    @Override
    public AiAssistantSendReplyVO sendMessage(Long userId, AiAssistantMessageSendDTO body) {
        if (userId == null || body == null || body.getSessionId() == null || !StringUtils.hasText(body.getContent())) {
            return buildBusyReply();
        }
        AiAssistantSession session = sessionMapper.selectById(body.getSessionId());
        if (session == null
                || !userId.equals(session.getUserId())
                || !isSessionOpen(session.getStatus())
                || !sameSessionDay(session, new Date())) {
            return buildBusyReply();
        }

        int senderType = body.getSenderType() == null ? AiAssistantMessage.SENDER_USER : body.getSenderType();
        if (senderType != AiAssistantMessage.SENDER_USER && senderType != AiAssistantMessage.SENDER_SYSTEM) {
            return buildBusyReply();
        }
        String content = body.getContent().trim();
        if (content.codePointCount(0, content.length()) > MESSAGE_LIMIT) {
            throw new BusinessException("消息不能超过 " + MESSAGE_LIMIT + " 个字");
        }
        String intent = senderType == AiAssistantMessage.SENDER_SYSTEM
                ? INTENT_RECOMMEND : resolveIntentByRuleThenModel(content);
        // 意图识别、天气和推荐 HTTP 均在写事务之外，模型只决定候选 ID。
        ReplyDraft draft = handleIntent(userId, intent, content, senderType);
        var reply = transactions.execute(status -> saveTurn(session, senderType, content, intent, draft));
        if (analysisObservationService != null) {
            analysisObservationService.recordRecommendationExposure(userId, session.getId(), reply.getAssistantMessageId(), reply);
        }
        return reply;
    }

    private AiAssistantSendReplyVO saveTurn(AiAssistantSession session, int senderType, String content,
                                            String intent, ReplyDraft draft) {
        Long userId = session.getUserId();
        AiAssistantSendReplyVO replyVO = finalizeReply(content, draft);
        Date now = new Date();
        if (!sameSessionDay(session, now)) throw new BusinessException("会话已过期，请重新进入");
        Long userMessageId = saveIncomingMessage(session.getId(), userId, senderType, content, now);

        AiAssistantMessage aiMessage = new AiAssistantMessage();
        aiMessage.setSessionId(session.getId());
        aiMessage.setSenderType(AiAssistantMessage.SENDER_AI);
        aiMessage.setSenderId(null);
        aiMessage.setContent(composeAiMessageText(replyVO));
        aiMessage.setIntent(intent);
        aiMessage.setMetadata(buildAiMetadata(intent, replyVO));
        aiMessage.setCreateTime(now);
        if (messageMapper.insert(aiMessage) != 1) throw new BusinessException("回复保存失败，请重试");

        if (sessionMapper.updateReplyState(session.getId(), userId, intent, replyVO.getAction(), now) != 1) {
            throw new BusinessException("会话不存在或已关闭");
        }
        replyVO.setUserMessageId(userMessageId);
        replyVO.setAssistantMessageId(aiMessage.getId());
        return replyVO;
    }

    @Override
    public boolean isUserSession(Long userId, Long sessionId) {
        return findOwnedSession(userId, sessionId) != null;
    }

    private AiAssistantSession findOwnedSession(Long userId, Long sessionId) {
        if (userId == null || sessionId == null) return null;
        AiAssistantSession session = sessionMapper.selectById(sessionId);
        return session != null && userId.equals(session.getUserId()) ? session : null;
    }

    @Override
    public List<AiAssistantMessageVO> listUserMessages(Long userId, Long sessionId, Long beforeId, Integer limit) {
        AiAssistantSession session = findOwnedSession(userId, sessionId);
        if (session == null) throw new BusinessException("无权限");
        if (!sameSessionDay(session, new Date())) return List.of();

        List<AiAssistantMessageVO> page = todayMessages(sessionId, beforeId, limit);
        List<List<Long>> idsByMessage = page.stream().map(this::historyDishIds).toList();
        List<Long> ids = idsByMessage.stream().flatMap(List::stream).distinct().toList();
        if (ids.isEmpty()) return page;

        Map<Long, AiAssistantDishCardVO> cards = cardsById(dishMapper.listOnSaleByIds(ids));
        for (int i = 0; i < page.size(); i++) {
            page.get(i).setDishes(idsByMessage.get(i).stream().map(cards::get).filter(Objects::nonNull).toList());
        }
        return page;
    }

    private List<Long> historyDishIds(AiAssistantMessageVO message) {
        if (!Objects.equals(message.getSenderType(), AiAssistantMessage.SENDER_AI)
                || !StringUtils.hasText(message.getMetadata())) return List.of();
        try {
            JsonNode ids = objectMapper.readTree(message.getMetadata()).path("dishIds");
            if (!ids.isArray()) return List.of();
            Set<Long> result = new LinkedHashSet<>();
            for (JsonNode id : ids) {
                if (id.isIntegralNumber() && id.canConvertToLong() && id.longValue() > 0) result.add(id.longValue());
            }
            return List.copyOf(result);
        } catch (JsonProcessingException ignored) {
            // 旧消息缺少有效推荐信息时仍显示原文。
            return List.of();
        }
    }

    private Map<Long, AiAssistantDishCardVO> cardsById(List<Dish> dishes) {
        if (dishes.isEmpty()) return Map.of();
        var flavors = buildFlavorMap(dishes.stream().map(Dish::getId).toList());
        Map<Long, AiAssistantDishCardVO> cards = new HashMap<>();
        for (Dish dish : dishes) {
            var groups = flavors.getOrDefault(dish.getId(), List.of());
            cards.put(dish.getId(), DishCandidate.of(dish, null, groups, objectMapper).toCardVO());
        }
        return cards;
    }

    @Override
    public List<AiAssistantMessageVO> listMessages(Long sessionId, Long beforeId, Integer limit) {
        if (sessionId == null || sessionMapper.selectById(sessionId) == null) return List.of();
        return todayMessages(sessionId, beforeId, limit);
    }

    private List<AiAssistantMessageVO> todayMessages(Long sessionId, Long beforeId, Integer limit) {
        Date dayStart = todayStart();
        Date nextDayStart = tomorrowStart();
        int size = normalizeLimit(limit);
        List<AiAssistantMessage> messages = messageMapper.listTodayBefore(sessionId, beforeId, size, dayStart, nextDayStart);
        if (messages == null || messages.isEmpty()) {
            return Collections.emptyList();
        }
        List<AiAssistantMessageVO> result = new ArrayList<>(messages.size());
        for (int i = messages.size() - 1; i >= 0; i--) {
            result.add(toMessageVO(messages.get(i)));
        }
        return result;
    }

    @Override
    public List<AiAssistantSessionSummaryVO> listOpenSessions() {
        Date dayStart = todayStart();
        Date nextDayStart = tomorrowStart();
        List<AiAssistantSession> sessions = sessionMapper.listActiveToday(dayStart, nextDayStart);
        if (sessions == null || sessions.isEmpty()) {
            return Collections.emptyList();
        }
        List<Long> userIds = sessions.stream().map(AiAssistantSession::getUserId).distinct().toList();
        Map<Long, User> userMap = buildUserMap(userIds);
        List<AiAssistantSessionSummaryVO> result = new ArrayList<>(sessions.size());
        for (AiAssistantSession session : sessions) {
            AiAssistantSessionSummaryVO vo = new AiAssistantSessionSummaryVO();
            vo.setId(session.getId());
            vo.setUserId(session.getUserId());
            vo.setStatus(session.getStatus());
            vo.setUpdateTime(session.getUpdateTime());
            User user = userMap.get(session.getUserId());
            if (user != null) {
                vo.setUserName(user.getName());
                vo.setUserAvatar(user.getAvatar());
            }
            AiAssistantMessage last = findLastMessage(session.getId());
            if (last != null) {
                vo.setLastMessagePreview(limitPreview(last.getContent()));
            }
            result.add(vo);
        }
        return result;
    }

    private Long saveIncomingMessage(Long sessionId, Long userId, int senderType, String content, Date now) {
        AiAssistantMessage message = new AiAssistantMessage();
        message.setSessionId(sessionId);
        message.setSenderType(senderType);
        message.setSenderId(senderType == AiAssistantMessage.SENDER_USER ? userId : null);
        message.setContent(content);
        message.setCreateTime(now);
        if (messageMapper.insert(message) != 1) throw new BusinessException("消息保存失败，请重试");
        return message.getId();
    }

    private record ReplyDraft(String text, List<DishCandidate> selected, Map<String, Object> payload) {
        ReplyDraft(String text) {
            this(text, List.of(), null);
        }
    }

    private ReplyDraft handleIntent(Long userId, String intent, String userText, int senderType) {
        if (INTENT_UNAVAILABLE.equals(intent)) {
            return new ReplyDraft(BUSY_REPLY);
        }
        if (INTENT_MANUAL_SERVICE.equals(intent)) {
            return new ReplyDraft("我可以先帮您推荐菜品；如需人工客服，请前往“客服消息”页面继续沟通。");
        }
        if (INTENT_ORDER_QUERY.equals(intent)) {
            return new ReplyDraft("您可以在“历史订单”页面查看订单状态与配送进度。");
        }
        if (INTENT_ORDER_REMIND.equals(intent)) {
            return new ReplyDraft("待接单时可在历史订单或订单详情点“催单”。这是模拟催单，商家不会收到提醒。需要沟通请打开“客服消息”。");
        }
        if (INTENT_ORDER_CANCEL.equals(intent)) {
            return new ReplyDraft("这里是模拟支付，没有实际扣款，无需等待退款到账。待付款或待接单时，在历史订单中打开详情，点“取消订单”。商家已接单后，请联系商家或打开“客服消息”。");
        }
        if (INTENT_ADDRESS_BOOK.equals(intent)) {
            return new ReplyDraft("修改或管理收货地址，请前往“地址管理”页面操作。");
        }
        if (INTENT_CART.equals(intent)) {
            return new ReplyDraft("购物车的增删与清空操作，请前往“购物车”页面处理。");
        }
        if (INTENT_OUT_OF_SCOPE.equals(intent)) {
            return new ReplyDraft("我当前主要支持菜品推荐、一键推荐、订单查询/催单/退款指引与人工客服引导。");
        }

        Set<String> excludes = new HashSet<>();
        if (senderType == AiAssistantMessage.SENDER_SYSTEM) {
            String rejectedDish = parseRejectedDishName(userText);
            if (StringUtils.hasText(rejectedDish)) {
                excludes.add(rejectedDish.trim());
            }
        }
        if (INTENT_ONE_KEY.equals(intent)) {
            return buildOneKeyRecommendReply(userId, userText, excludes);
        }
        return buildRecommendReply(userId, userText, excludes, false);
    }

    private ReplyDraft buildOneKeyRecommendReply(Long userId, String userText, Set<String> excludes) {
        List<Orders> orders = ordersMapper.listRecentForRecommendation(userId, 30);
        boolean insufficientHistory = orders == null || orders.size() < 5;
        List<Long> analyzedDishIds = analysisApplicationService.listRecommendedDishIdsForUser(userId, CANDIDATE_LIMIT);
        if (analyzedDishIds != null && !analyzedDishIds.isEmpty()) {
            List<DishCandidate> analyzedCandidates = buildDishCandidatesByIds(analyzedDishIds, excludes);
            if (!analyzedCandidates.isEmpty()) {
                String historySummary = "已使用聚类与热度分析结果生成候选菜品。";
                return withHistoryHint(callModelForRecommend(
                        userText,
                        analyzedCandidates,
                        historySummary,
                        true,
                        buildAnalysisPayload("one_key_analysis", resolveCurrentHeatModelVersion(), false),
                        resolveWeatherSummary(userId)
                ), insufficientHistory);
            }
        }

        if (insufficientHistory) {
            return buildRecommendReply(userId, userText, excludes, true);
        }
        List<Long> orderIds = orders.stream().map(Orders::getId).toList();
        if (orderIds.isEmpty()) {
            return buildRecommendReply(userId, userText, excludes, true);
        }
        List<OrderDetail> details = orderDetailMapper.listDishDetailsForOrders(orderIds);
        if (details == null || details.isEmpty()) {
            return buildRecommendReply(userId, userText, excludes, true);
        }
        Map<Long, Integer> freq = new HashMap<>();
        for (OrderDetail detail : details) {
            if (detail.getDishId() == null) {
                continue;
            }
            int add = detail.getNumber() == null ? 1 : Math.max(1, detail.getNumber());
            freq.put(detail.getDishId(), freq.getOrDefault(detail.getDishId(), 0) + add);
        }
        List<Long> sortedDishIds = freq.entrySet().stream()
                .sorted((a, b) -> Integer.compare(b.getValue(), a.getValue()))
                .map(Map.Entry::getKey)
                .limit(CANDIDATE_LIMIT)
                .toList();
        if (sortedDishIds.isEmpty()) {
            return buildRecommendReply(userId, userText, excludes, true);
        }
        List<DishCandidate> candidates = buildDishCandidatesByIds(sortedDishIds, excludes);
        if (candidates.isEmpty()) {
            return buildRecommendReply(userId, userText, excludes, true);
        }
        String historySummary = "历史偏好菜品ID频次：" + freq.entrySet().stream()
                .sorted((a, b) -> Integer.compare(b.getValue(), a.getValue()))
                .limit(5)
                .map(e -> e.getKey() + ":" + e.getValue())
                .collect(Collectors.joining(", "));
        return callModelForRecommend(
                userText,
                candidates,
                historySummary,
                true,
                buildAnalysisPayload("one_key_history", resolveCurrentHeatModelVersion(), true),
                resolveWeatherSummary(userId)
        );
    }

    private ReplyDraft buildRecommendReply(Long userId, String userText, Set<String> excludes, boolean appendHistoryHint) {
        String weatherSummary = resolveWeatherSummary(userId);
        AnalyzedRecommendSelection analyzedSelection = selectAnalyzedRecommendSelection(userId, userText, excludes, appendHistoryHint);
        if (!analyzedSelection.candidates().isEmpty()) {
            return withHistoryHint(callModelForRecommend(
                    userText,
                    analyzedSelection.candidates(),
                    analyzedSelection.historySummary(),
                    false,
                    buildAnalysisPayload(
                            analyzedSelection.strategy(),
                            analyzedSelection.modelVersion(),
                            analyzedSelection.fallback()
                    ),
                    weatherSummary
            ), appendHistoryHint);
        }
        List<DishCandidate> candidates = buildDishCandidates(excludes, weatherSummary, userText);
        if (candidates.isEmpty()) {
            return new ReplyDraft("暂时没有可推荐的菜品，您可以稍后再试。");
        }
        String historySummary = appendHistoryHint ? "暂无足够可用的历史偏好，已使用普通推荐候选。" : "无特殊历史偏好。";
        return withHistoryHint(callModelForRecommend(
                userText,
                candidates,
                historySummary,
                false,
                buildAnalysisPayload("rule_fallback", resolveCurrentHeatModelVersion(), true),
                weatherSummary
        ), appendHistoryHint);
    }

    private ReplyDraft withHistoryHint(ReplyDraft reply, boolean unavailable) {
        if (!unavailable || reply.selected().isEmpty()) return reply;
        return new ReplyDraft("暂无足够可用的历史偏好，先为您普通推荐。" + reply.text(), reply.selected(), reply.payload());
    }

    private AnalyzedRecommendSelection selectAnalyzedRecommendSelection(
            Long userId,
            String userText,
            Set<String> excludes,
            boolean appendHistoryHint
    ) {
        if (analysisApplicationService == null) {
            return AnalyzedRecommendSelection.empty();
        }
        if (shouldPreferHeatRecommendations(userText)) {
            List<DishHeatPredictionVO> heatPredictions = analysisApplicationService.listHeatPredictions(LocalDate.now(APP_ZONE), CANDIDATE_LIMIT);
            List<Long> hotDishIds = heatPredictions.stream()
                    .map(DishHeatPredictionVO::getDishId)
                    .filter(Objects::nonNull)
                    .toList();
            List<DishCandidate> hotCandidates = buildDishCandidatesByIds(hotDishIds, excludes);
            if (!hotCandidates.isEmpty()) {
                return new AnalyzedRecommendSelection(
                        hotCandidates,
                        "已根据热度分析结果优先筛选最近热门菜品。",
                        resolveModelVersion(heatPredictions),
                        "heat_analysis",
                        false
                );
            }
        }

        List<Long> analyzedDishIds = analysisApplicationService.listRecommendedDishIdsForUser(userId, CANDIDATE_LIMIT);
        List<DishCandidate> analyzedCandidates = buildDishCandidatesByIds(analyzedDishIds, excludes);
        if (!analyzedCandidates.isEmpty()) {
            String historySummary = appendHistoryHint
                    ? "暂无足够可用的历史偏好，已优先使用热度分析与冷启动候选进行推荐。"
                    : "已优先使用用户分群与热度分析结果生成候选菜品。";
            return new AnalyzedRecommendSelection(
                    analyzedCandidates,
                    historySummary,
                    resolveCurrentHeatModelVersion(),
                    "analysis_personalized",
                    appendHistoryHint
            );
        }
        return AnalyzedRecommendSelection.empty();
    }
    private ReplyDraft callModelForRecommend(
            String userText,
            List<DishCandidate> candidates,
            String historySummary,
            boolean oneKey,
            Map<String, Object> payload,
            String weatherSummary
    ) {
        int desiredDishCount = resolveDesiredDishCount(userText);
        String candidateJson = safeWriteJson(candidates.stream().map(DishCandidate::toMap).toList());
        String systemPrompt = buildRecommendPrompt(weatherSummary, candidateJson, historySummary, oneKey, desiredDishCount);
        try {
            String raw = aiModelService.chat(systemPrompt, modelInput(userText));
            Map<Long, DishCandidate> allowed = new HashMap<>();
            for (DishCandidate candidate : candidates) allowed.put(candidate.getDishId(), candidate);
            var selected = AiRecommendationParser.parse(objectMapper, raw, allowed.keySet());
            return new ReplyDraft(selected.reply(), selected.dishIds().stream().map(allowed::get).toList(), payload);
        } catch (Exception ex) {
            log.warn("AI recommendation unavailable: {}", ex.getClass().getSimpleName());
            return new ReplyDraft(BUSY_REPLY);
        }
    }

    private String resolveWeatherSummary(Long userId) {
        try {
            AddressBook address = addressBookMapper.findDefaultByUser(userId);
            if (address == null) return null;
            String city = address.getCityName();
            return StringUtils.hasText(city) ? aiWeatherService.getWeatherSummary(city) : null;
        } catch (Exception ex) {
            log.warn("AI weather unavailable: {}", ex.getClass().getSimpleName());
            return null;
        }
    }

    private List<DishCandidate> buildDishCandidates(Set<String> excludes, String weatherSummary, String userText) {
        List<Dish> dishes = dishMapper.listOnSaleCandidates(DISH_QUERY_LIMIT);
        if (dishes == null || dishes.isEmpty()) {
            return Collections.emptyList();
        }
        Map<Long, String> categoryMap = buildCategoryNameMap(dishes.stream().map(Dish::getCategoryId).toList());
        Map<Long, List<DishFlavor>> flavorMap = buildFlavorMap(dishes.stream().map(Dish::getId).toList());
        List<DishCandidate> all = new ArrayList<>();
        for (Dish dish : dishes) {
            if (dish == null || dish.getId() == null) {
                continue;
            }
            if (excludes.contains(dish.getName())) {
                continue;
            }
            all.add(DishCandidate.of(
                    dish,
                    categoryMap.get(dish.getCategoryId()),
                    flavorMap.getOrDefault(dish.getId(), List.of()),
                    objectMapper
            ));
        }
        if (all.isEmpty()) {
            return Collections.emptyList();
        }
        List<DishCandidate> byPreference = applyPreferenceRule(all, userText);
        List<DishCandidate> byWeather = applyWeatherRule(byPreference, weatherSummary);
        return byWeather.stream().limit(CANDIDATE_LIMIT).toList();
    }

    private List<DishCandidate> buildDishCandidatesByIds(List<Long> dishIds, Set<String> excludes) {
        if (dishIds == null || dishIds.isEmpty()) {
            return Collections.emptyList();
        }
        List<Dish> dishes = dishMapper.listOnSaleByIds(dishIds);
        if (dishes == null || dishes.isEmpty()) {
            return Collections.emptyList();
        }
        Map<Long, Dish> dishMap = dishes.stream()
                .filter(d -> d.getId() != null && d.getStatus() != null && d.getStatus() == 1)
                .collect(Collectors.toMap(Dish::getId, d -> d, (a, b) -> a));
        Map<Long, String> categoryMap = buildCategoryNameMap(dishes.stream().map(Dish::getCategoryId).toList());
        Map<Long, List<DishFlavor>> flavorMap = buildFlavorMap(dishIds);
        List<DishCandidate> result = new ArrayList<>();
        for (Long dishId : dishIds) {
            Dish dish = dishMap.get(dishId);
            if (dish == null || excludes.contains(dish.getName())) {
                continue;
            }
            result.add(DishCandidate.of(
                    dish,
                    categoryMap.get(dish.getCategoryId()),
                    flavorMap.getOrDefault(dish.getId(), List.of()),
                    objectMapper
            ));
        }
        return result;
    }

    private Map<Long, List<DishFlavor>> buildFlavorMap(List<Long> dishIds) {
        if (dishIds == null || dishIds.isEmpty()) {
            return Collections.emptyMap();
        }
        List<DishFlavor> flavors = dishFlavorMapper.listByDishes(dishIds);
        if (flavors == null || flavors.isEmpty()) {
            return Collections.emptyMap();
        }
        Map<Long, List<DishFlavor>> map = new HashMap<>();
        for (DishFlavor flavor : flavors) {
            if (flavor.getDishId() == null) {
                continue;
            }
            map.computeIfAbsent(flavor.getDishId(), k -> new ArrayList<>()).add(flavor);
        }
        return map;
    }

    private Map<Long, String> buildCategoryNameMap(List<Long> categoryIds) {
        if (categoryIds == null || categoryIds.isEmpty()) {
            return Collections.emptyMap();
        }
        List<Long> validIds = categoryIds.stream().filter(id -> id != null && id > 0).distinct().toList();
        if (validIds.isEmpty()) {
            return Collections.emptyMap();
        }
        List<Category> categories = categoryMapper.selectBatchIds(validIds);
        if (categories == null || categories.isEmpty()) {
            return Collections.emptyMap();
        }
        Map<Long, String> map = new HashMap<>();
        for (Category category : categories) {
            if (category.getId() == null || !StringUtils.hasText(category.getName())) {
                continue;
            }
            map.put(category.getId(), category.getName().trim());
        }
        return map;
    }

    private List<DishCandidate> applyWeatherRule(List<DishCandidate> candidates, String weatherSummary) {
        if (!StringUtils.hasText(weatherSummary)) {
            return candidates;
        }
        String lower = weatherSummary.toLowerCase(Locale.ROOT);
        boolean rainLike = lower.contains("雨") || lower.contains("雪") || lower.contains("冰雹");
        Integer temp = parseTemp(weatherSummary);
        boolean cold = temp != null && temp < 10;
        if (!rainLike && !cold) {
            return candidates;
        }
        List<DishCandidate> sorted = new ArrayList<>(candidates);
        sorted.sort((a, b) -> Boolean.compare(isWarmDish(b), isWarmDish(a)));
        return sorted;
    }

    private List<DishCandidate> applyPreferenceRule(List<DishCandidate> candidates, String userText) {
        List<String> keys = extractPreferenceKeywords(userText);
        if (keys.isEmpty()) {
            return candidates;
        }
        List<DishCandidate> matched = candidates.stream().filter(candidate -> matchCandidate(candidate, keys)).toList();
        if (!matched.isEmpty()) {
            return matched;
        }
        return candidates;
    }

    private List<String> extractPreferenceKeywords(String userText) {
        if (!StringUtils.hasText(userText)) {
            return Collections.emptyList();
        }
        String text = userText.toLowerCase(Locale.ROOT);
        List<String> keys = new ArrayList<>();
        if (text.contains("粤") || text.contains("粤式") || text.contains("广东") || text.contains("广式") || text.contains("烧腊")) {
            keys.add("粤");
            keys.add("粤式");
            keys.add("广东");
            keys.add("广式");
            keys.add("烧腊");
        }
        if (text.contains("川") || text.contains("川味") || text.contains("川菜") || text.contains("麻辣")) {
            keys.add("川");
            keys.add("川味");
            keys.add("川菜");
            keys.add("麻辣");
        }
        if (text.contains("湘") || text.contains("湘味") || text.contains("湘菜")) {
            keys.add("湘");
            keys.add("湘味");
            keys.add("湘菜");
        }
        if (text.contains("清淡")) {
            keys.add("清淡");
            keys.add("汤");
        }
        if (text.contains("不辣")) {
            keys.add("不辣");
        }
        return keys.stream().distinct().toList();
    }

    private boolean matchCandidate(DishCandidate candidate, List<String> keys) {
        StringBuilder text = new StringBuilder();
        text.append(candidate.getName() == null ? "" : candidate.getName()).append(" ");
        text.append(candidate.getCategoryName() == null ? "" : candidate.getCategoryName()).append(" ");
        text.append(candidate.getDescription() == null ? "" : candidate.getDescription()).append(" ");
        List<String> flavors = candidate.getFlavors();
        if (flavors != null && !flavors.isEmpty()) {
            text.append(String.join(" ", flavors));
        }
        String all = text.toString().toLowerCase(Locale.ROOT);
        for (String key : keys) {
            if (all.contains(key.toLowerCase(Locale.ROOT))) {
                return true;
            }
        }
        return false;
    }

    private boolean isWarmDish(DishCandidate candidate) {
        String desc = candidate.getDescription() == null ? "" : candidate.getDescription();
        String text = (candidate.getName() + " " + desc).toLowerCase(Locale.ROOT);
        return text.contains("汤") || text.contains("粥") || text.contains("锅")
                || text.contains("煲") || text.contains("热");
    }

    private Integer parseTemp(String weatherSummary) {
        Matcher matcher = TEMP_PATTERN.matcher(weatherSummary);
        if (!matcher.find()) {
            matcher = FALLBACK_TEMP_PATTERN.matcher(weatherSummary);
            if (!matcher.find()) {
                return null;
            }
        }
        try {
            return Integer.valueOf(matcher.group(1));
        } catch (Exception ex) {
            return null;
        }
    }

    private String resolveIntentByRuleThenModel(String text) {
        String byRule = resolveIntentByRule(text);
        if (!"unknown".equals(byRule)) {
            return byRule;
        }
        try {
            String modelOutput = aiModelService.chat(buildIntentClassifierPrompt(), modelInput(text));
            IntentClassifyResult classifyResult = parseIntentClassifyResult(modelOutput);
            if (classifyResult == null || !ALLOWED_INTENTS.contains(classifyResult.intent())) {
                return INTENT_UNAVAILABLE;
            }
            if (classifyResult.confidence() >= INTENT_CONFIDENCE_THRESHOLD) {
                return classifyResult.intent();
            }
        } catch (Exception ex) {
            log.warn("Intent model classify unavailable: {}", ex.getClass().getSimpleName());
            return INTENT_UNAVAILABLE;
        }
        return INTENT_OUT_OF_SCOPE;
    }

    private String resolveIntentByRule(String text) {
        if (!StringUtils.hasText(text)) {
            return INTENT_OUT_OF_SCOPE;
        }
        String lower = text.toLowerCase(Locale.ROOT);
        if (lower.contains("地址") || lower.contains("收货地址") || lower.contains("地址簿")) {
            return INTENT_ADDRESS_BOOK;
        }
        if (lower.contains("购物车") || lower.contains("清空购物车")) {
            return INTENT_CART;
        }
        if (lower.contains("一键推荐")) return INTENT_ONE_KEY;
        if (lower.contains("人工") || lower.contains("客服")) return INTENT_MANUAL_SERVICE;
        if (lower.contains("催单")) return INTENT_ORDER_REMIND;
        if (lower.contains("退单") || lower.contains("退款")
                || (lower.contains("取消") && lower.contains("单"))) return INTENT_ORDER_CANCEL;
        if (lower.contains("订单") || lower.contains("查单")) return INTENT_ORDER_QUERY;
        if (lower.contains("推荐")
                || lower.contains("吃什么")
                || lower.contains("不辣")
                || lower.contains("清淡")
                || lower.contains("热门")
                || lower.contains("最火")
                || lower.contains("热度")) {
            return INTENT_RECOMMEND;
        }
        return "unknown";
    }

    private boolean shouldPreferHeatRecommendations(String userText) {
        if (!StringUtils.hasText(userText)) {
            return false;
        }
        String lower = userText.toLowerCase(Locale.ROOT);
        return lower.contains("热门")
                || lower.contains("最火")
                || lower.contains("爆款")
                || lower.contains("热度")
                || lower.contains("人气")
                || lower.contains("热销");
    }

    private Map<String, Object> buildAnalysisPayload(String strategy, String modelVersion, boolean fallback) {
        Map<String, Object> payload = new HashMap<>();
        payload.put("analysisStrategy", strategy);
        payload.put("analysisModelVersion", modelVersion);
        payload.put("analysisFallback", fallback);
        return payload;
    }

    private String resolveCurrentHeatModelVersion() {
        return resolveModelVersion(analysisApplicationService == null
                ? Collections.emptyList()
                : analysisApplicationService.listHeatPredictions(LocalDate.now(APP_ZONE), 1));
    }

    private String resolveModelVersion(List<DishHeatPredictionVO> heatPredictions) {
        if (heatPredictions == null || heatPredictions.isEmpty()) {
            return "unknown";
        }
        return heatPredictions.stream()
                .map(DishHeatPredictionVO::getModelVersion)
                .filter(StringUtils::hasText)
                .findFirst()
                .orElse("unknown");
    }

    private String buildIntentClassifierPrompt() {
        return """
You are an intent classifier for a food delivery assistant.
Return JSON only with keys: intent, confidence.
intent must be one of: recommend_dish, one_key_recommend, order_query, order_remind, order_cancel, manual_service, address_book_manage, cart_manage, out_of_scope.
confidence must be a decimal between 0 and 1.
If uncertain, choose out_of_scope.
Do not output markdown or explanations.
""";
    }

    private IntentClassifyResult parseIntentClassifyResult(String output) {
        if (!StringUtils.hasText(output)) {
            return null;
        }
        try {
            JsonNode node = AiRecommendationParser.readObject(objectMapper, output);
            JsonNode intent = node.path("intent");
            JsonNode confidence = node.path("confidence");
            if (!intent.isTextual() || !StringUtils.hasText(intent.textValue()) || !confidence.isNumber()
                    || !Double.isFinite(confidence.doubleValue()) || confidence.doubleValue() < 0 || confidence.doubleValue() > 1) {
                return null;
            }
            return new IntentClassifyResult(intent.textValue().trim().toLowerCase(Locale.ROOT), confidence.doubleValue());
        } catch (Exception ex) {
            return null;
        }
    }

    private String buildRecommendPrompt(
            String weatherSummary,
            String candidateDishes,
            String historySummary,
            boolean oneKey,
            int desiredDishCount
    ) {
        return """
You are the Yuweiju takeout AI assistant, only for dish recommendation and ordering guidance.
Output JSON only with keys: reply, dishes, action, payload.
action must be suggest_dish and payload must be null.
dishes must be a nonempty array of objects with numeric integer dishId selected from candidate dishes only.
Return only dishId for each dish. The server supplies all other menu fields.
If user has flavor/cuisine preference and matched candidates exist, do not answer "none available".
If user asks for exactly one dish, dishes must contain exactly one item.
Weather summary: %s
History summary: %s
Candidates: %s
Scenario: %s
Desired dish count: %s
""".formatted(
                weatherSummary == null ? "none" : weatherSummary,
                historySummary == null ? "none" : historySummary,
                candidateDishes,
                oneKey ? "one_key_recommend" : "recommend",
                desiredDishCount
        );
    }

    private AiAssistantSendReplyVO finalizeReply(String userText, ReplyDraft draft) {
        if (draft.selected().isEmpty()) return buildGuideReply(draft.text());

        // 先核对模型选中的全部 ID，再限制展示数量。共享锁保持到本轮消息提交。
        var ids = draft.selected().stream().map(DishCandidate::getDishId).toList();
        var cards = cardsById(dishMapper.listOnSaleForReply(ids));
        if (!cards.keySet().containsAll(ids)) return buildBusyReply();

        int count = resolveDesiredDishCount(userText);
        AiAssistantSendReplyVO reply = new AiAssistantSendReplyVO();
        reply.setReply(draft.text());
        reply.setDishes(ids.stream().limit(count).map(cards::get).toList());
        reply.setAction(ACTION_SUGGEST_DISH);
        reply.setPayload(draft.payload());
        boolean changed = draft.selected().stream().anyMatch(dish -> {
            var current = cards.get(dish.getDishId());
            return !Objects.equals(dish.name, current.getName()) || !Objects.equals(dish.price, current.getPrice());
        });
        if (changed) {
            reply.setReply("菜单刚刚更新，请按下方菜卡核对菜名和价格。");
        } else if (count == 1 && (NONE_STYLE_REPLY_PATTERN.matcher(draft.text()).find()
                || MULTI_DISH_REPLY_PATTERN.matcher(draft.text()).find())) {
            reply.setReply("为您推荐一道菜：" + reply.getDishes().get(0).getName() + "。");
        }
        return fitsMessageColumn(reply) ? reply : buildBusyReply();
    }

    private int resolveDesiredDishCount(String userText) {
        if (!StringUtils.hasText(userText)) {
            return 3;
        }
        return SINGLE_DISH_REQUEST_PATTERN.matcher(userText).find() ? 1 : 3;
    }

    private AiAssistantSendReplyVO buildGuideReply(String reply) {
        AiAssistantSendReplyVO vo = new AiAssistantSendReplyVO();
        vo.setReply(reply);
        vo.setDishes(Collections.emptyList());
        vo.setAction(null);
        vo.setPayload(null);
        return vo;
    }

    private AiAssistantSendReplyVO buildBusyReply() {
        return buildGuideReply(BUSY_REPLY);
    }

    private String parseRejectedDishName(String text) {
        if (!StringUtils.hasText(text)) {
            return null;
        }
        Matcher matcher = REJECT_DISH_PATTERN.matcher(text);
        return matcher.find() ? matcher.group(1) : null;
    }

    private static String modelInput(String text) {
        return text == null ? null : CONTACT_IN_TEXT.matcher(text).replaceAll("[已隐藏]");
    }

    private boolean isSessionOpen(Integer status) {
        return status != null && status == AiAssistantSession.STATUS_OPEN;
    }

    private boolean sameSessionDay(AiAssistantSession session, Date time) {
        return session.getCreateTime() != null && session.getCreateTime().toInstant().atZone(APP_ZONE).toLocalDate()
                .equals(time.toInstant().atZone(APP_ZONE).toLocalDate());
    }

    private Date todayStart() {
        LocalDate today = LocalDate.now(APP_ZONE);
        LocalDateTime todayStart = today.atStartOfDay();
        return Date.from(todayStart.atZone(APP_ZONE).toInstant());
    }

    private Date tomorrowStart() {
        LocalDate tomorrow = LocalDate.now(APP_ZONE).plusDays(1);
        LocalDateTime tomorrowStart = tomorrow.atStartOfDay();
        return Date.from(tomorrowStart.atZone(APP_ZONE).toInstant());
    }

    private int normalizeLimit(Integer limit) {
        if (limit == null || limit < 1) {
            return DEFAULT_LIMIT;
        }
        return Math.min(limit, MAX_LIMIT);
    }

    private AiAssistantSessionVO toSessionVO(AiAssistantSession session) {
        AiAssistantSessionVO vo = new AiAssistantSessionVO();
        vo.setId(session.getId());
        vo.setUserId(session.getUserId());
        vo.setStatus(session.getStatus());
        vo.setCreateTime(session.getCreateTime());
        vo.setUpdateTime(session.getUpdateTime());
        vo.setCloseTime(session.getCloseTime());
        return vo;
    }

    private AiAssistantMessageVO toMessageVO(AiAssistantMessage message) {
        AiAssistantMessageVO vo = new AiAssistantMessageVO();
        vo.setId(message.getId());
        vo.setSessionId(message.getSessionId());
        vo.setSenderType(message.getSenderType());
        vo.setSenderId(message.getSenderId());
        vo.setContent(message.getContent());
        vo.setIntent(message.getIntent());
        vo.setMetadata(message.getMetadata());
        vo.setCreateTime(message.getCreateTime());
        return vo;
    }

    private Map<Long, User> buildUserMap(List<Long> userIds) {
        if (userIds == null || userIds.isEmpty()) {
            return Collections.emptyMap();
        }
        List<User> users = userMapper.selectBatchIds(userIds);
        if (users == null || users.isEmpty()) {
            return Collections.emptyMap();
        }
        Map<Long, User> map = new HashMap<>();
        for (User user : users) {
            if (user.getId() != null) {
                map.put(user.getId(), user);
            }
        }
        return map;
    }

    private AiAssistantMessage findLastMessage(Long sessionId) {
        return messageMapper.findLast(sessionId);
    }

    private String limitPreview(String content) {
        if (!StringUtils.hasText(content)) {
            return "暂无消息";
        }
        String trimmed = content.trim();
        if (trimmed.length() <= 60) {
            return trimmed;
        }
        return trimmed.substring(0, 60) + "...";
    }

    private String buildAiMetadata(String intent, AiAssistantSendReplyVO replyVO) {
        Map<String, Object> metadata = new HashMap<>();
        metadata.put("intent", intent);
        metadata.put("action", replyVO.getAction());
        metadata.put("dishCount", replyVO.getDishes() == null ? 0 : replyVO.getDishes().size());
        metadata.put("dishIds", replyVO.getDishes() == null ? List.of() :
                replyVO.getDishes().stream().map(AiAssistantDishCardVO::getDishId).filter(Objects::nonNull).toList());
        metadata.put("dishNames", replyVO.getDishes() == null ? List.of() :
                replyVO.getDishes().stream().map(AiAssistantDishCardVO::getName).toList());
        if (replyVO.getPayload() instanceof Map<?, ?> payload) {
            metadata.put("payload", payload);
        }
        return safeWriteJson(metadata);
    }

    private boolean fitsMessageColumn(AiAssistantSendReplyVO reply) {
        String text = composeAiMessageText(reply);
        // The existing VARCHAR(2000) stores Unicode characters, including appended server dish names.
        return text.codePointCount(0, text.length()) <= MESSAGE_LIMIT;
    }

    private String composeAiMessageText(AiAssistantSendReplyVO replyVO) {
        String reply = replyVO == null || !StringUtils.hasText(replyVO.getReply()) ? "好的" : replyVO.getReply().trim();
        if (replyVO == null || replyVO.getDishes() == null || replyVO.getDishes().isEmpty()) {
            return reply;
        }
        StringBuilder builder = new StringBuilder(reply).append("\n");
        for (AiAssistantDishCardVO dish : replyVO.getDishes()) {
            if (dish != null && StringUtils.hasText(dish.getName())) {
                builder.append("· ").append(dish.getName().trim()).append("\n");
            }
        }
        return builder.toString().trim();
    }

    private String safeWriteJson(Object object) {
        try {
            return objectMapper.writeValueAsString(object);
        } catch (Exception ex) {
            return "{}";
        }
    }

    private record IntentClassifyResult(String intent, double confidence) {
    }

    private record AnalyzedRecommendSelection(
            List<DishCandidate> candidates,
            String historySummary,
            String modelVersion,
            String strategy,
            boolean fallback
    ) {

        private static AnalyzedRecommendSelection empty() {
            return new AnalyzedRecommendSelection(Collections.emptyList(), null, "unknown", "unknown", true);
        }
    }

    private static final class DishCandidate {
        private final Long dishId;
        private final String name;
        private final BigDecimal price;
        private final String imageUrl;
        private final List<String> flavors;
        private final List<FlavorGroup> flavorGroups;
        private final String description;
        private final String categoryName;

        private DishCandidate(Long dishId, String name, BigDecimal price, String imageUrl,
                              List<FlavorGroup> flavorGroups, String description, String categoryName) {
            this.dishId = dishId;
            this.name = name;
            this.price = price;
            this.imageUrl = imageUrl;
            this.flavorGroups = flavorGroups;
            this.flavors = flavorGroups.stream().flatMap(group -> group.values().stream()).distinct().toList();
            this.description = description;
            this.categoryName = categoryName;
        }

        static DishCandidate of(Dish dish, String categoryName, List<DishFlavor> flavorList, ObjectMapper objectMapper) {
            return new DishCandidate(
                    dish.getId(),
                    dish.getName(),
                    dish.getPrice(),
                    dish.getImage(),
                    parseFlavorGroups(flavorList, objectMapper),
                    dish.getDescription(),
                    categoryName
            );
        }

        private static List<FlavorGroup> parseFlavorGroups(List<DishFlavor> flavorList, ObjectMapper objectMapper) {
            List<FlavorGroup> result = new ArrayList<>();
            for (DishFlavor flavor : flavorList) {
                if (!StringUtils.hasText(flavor.getValue())) continue;
                List<String> values = parseFlavorValues(flavor.getValue().trim(), objectMapper).stream()
                        .filter(StringUtils::hasText).map(String::trim).toList();
                if (!values.isEmpty()) {
                    result.add(new FlavorGroup(Objects.toString(flavor.getName(), ""), values));
                }
            }
            return result;
        }

        private static List<String> parseFlavorValues(String value, ObjectMapper objectMapper) {
            if (value.startsWith("[") && value.endsWith("]")) {
                try {
                    return objectMapper.readValue(value, new TypeReference<>() {});
                } catch (JsonProcessingException ignored) {
                    // 非标准数组沿用旧卡片的逗号解析规则。
                }
            }
            return List.of(value.replace("\"", "").split(","));
        }

        Long getDishId() {
            return dishId;
        }

        String getName() {
            return name;
        }

        String getDescription() {
            return description;
        }

        String getCategoryName() {
            return categoryName;
        }

        List<String> getFlavors() {
            return flavors;
        }

        AiAssistantDishCardVO toCardVO() {
            AiAssistantDishCardVO vo = new AiAssistantDishCardVO();
            vo.setDishId(dishId);
            vo.setName(name);
            vo.setPrice(price);
            vo.setImageUrl(imageUrl);
            vo.setFlavors(flavors);
            vo.setFlavorGroups(flavorGroups);
            return vo;
        }

        Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("dishId", dishId);
            map.put("name", modelInput(name));
            map.put("price", price);
            map.put("flavors", flavors.stream().map(AiAssistantApplicationServiceImpl::modelInput).toList());
            map.put("description", modelInput(description));
            map.put("categoryName", modelInput(categoryName));
            return map;
        }
    }
}

