package com.gary.bilibili.user.mapper;

import com.gary.bilibili.user.vo.NotificationItemVO;
import org.apache.ibatis.annotations.Param;

import java.time.LocalDateTime;
import java.util.List;

public interface NotificationMapper {

    List<NotificationItemVO> selectReplies(@Param("userId") long userId, @Param("beforeTime") LocalDateTime beforeTime,
                                           @Param("beforeId") Long beforeId, @Param("limit") int limit);

    List<NotificationItemVO> selectReviews(@Param("userId") long userId, @Param("beforeTime") LocalDateTime beforeTime,
                                           @Param("beforeId") Long beforeId, @Param("limit") int limit);

    long countUnread(@Param("userId") long userId);

    void markAllRead(@Param("userId") long userId);

    void markReplyRead(@Param("userId") long userId, @Param("sourceId") long sourceId);

    void markReviewRead(@Param("userId") long userId, @Param("sourceId") long sourceId);
}
