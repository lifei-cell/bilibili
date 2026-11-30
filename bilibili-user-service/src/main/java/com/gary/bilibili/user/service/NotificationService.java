package com.gary.bilibili.user.service;

import cn.dev33.satoken.stp.StpUtil;
import com.gary.bilibili.common.exception.BusinessException;
import com.gary.bilibili.user.mapper.NotificationMapper;
import com.gary.bilibili.user.vo.NotificationItemVO;
import com.gary.bilibili.user.vo.NotificationPageVO;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;

@Service
public class NotificationService {

    private final NotificationMapper mapper;

    public NotificationService(NotificationMapper mapper) {
        this.mapper = mapper;
    }

    public NotificationPageVO list(String type, int size, LocalDateTime beforeTime, Long beforeId) {
        long userId = StpUtil.getLoginIdAsLong();
        if ((beforeTime == null) != (beforeId == null)) {
            throw new BusinessException("请同时提供翻页时间和消息ID");
        }
        List<NotificationItemVO> items = "reply".equals(type)
                ? mapper.selectReplies(userId, beforeTime, beforeId, size + 1)
                : mapper.selectReviews(userId, beforeTime, beforeId, size + 1);
        if (items.size() <= size) {
            return new NotificationPageVO(items, null);
        }
        NotificationItemVO lastItem = items.get(size - 1);
        return new NotificationPageVO(List.copyOf(items.subList(0, size)),
                new NotificationPageVO.Cursor(lastItem.getCreatedAt(), lastItem.getId()));
    }

    public long countUnread() {
        return mapper.countUnread(StpUtil.getLoginIdAsLong());
    }

    @Transactional(isolation = Isolation.READ_COMMITTED)
    public void markAllRead(long userId) {
        mapper.markAllRead(userId);
    }

    public void markRead(String type, long sourceId) {
        long userId = StpUtil.getLoginIdAsLong();
        if ("reply".equals(type)) {
            mapper.markReplyRead(userId, sourceId);
        } else {
            mapper.markReviewRead(userId, sourceId);
        }
    }
}
