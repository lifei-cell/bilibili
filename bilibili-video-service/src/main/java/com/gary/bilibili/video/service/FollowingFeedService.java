package com.gary.bilibili.video.service;

import cn.dev33.satoken.stp.StpUtil;
import com.gary.bilibili.common.exception.BusinessException;
import com.gary.bilibili.video.mapper.FollowingFeedMapper;
import com.gary.bilibili.video.vo.FollowingFeedVO;
import com.gary.bilibili.video.vo.FollowingVideoVO;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.List;

@Service
public class FollowingFeedService {

    private final FollowingFeedMapper feedMapper;

    public FollowingFeedService(FollowingFeedMapper feedMapper) {
        this.feedMapper = feedMapper;
    }

    public FollowingFeedVO list(int size, LocalDateTime beforeTime, Long beforeId) {
        long viewerId = StpUtil.getLoginIdAsLong();
        if ((beforeTime == null) != (beforeId == null)) {
            throw new BusinessException("请同时提供翻页时间和视频ID");
        }
        List<FollowingVideoVO> rows = feedMapper.selectPage(viewerId, beforeTime, beforeId, size + 1);
        if (rows.size() <= size) {
            return new FollowingFeedVO(rows, null);
        }
        FollowingVideoVO lastVisible = rows.get(size - 1);
        return new FollowingFeedVO(List.copyOf(rows.subList(0, size)),
                new FollowingFeedVO.Cursor(lastVisible.getPublishedAt(), lastVisible.getId()));
    }
}
