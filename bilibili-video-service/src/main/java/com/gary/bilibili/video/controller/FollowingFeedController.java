package com.gary.bilibili.video.controller;

import com.gary.bilibili.common.result.Result;
import com.gary.bilibili.video.service.FollowingFeedService;
import com.gary.bilibili.video.vo.FollowingFeedVO;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDateTime;

@Validated
@RestController
@RequestMapping({"/video/following", "/api/video/following"})
public class FollowingFeedController {

    private final FollowingFeedService feedService;

    public FollowingFeedController(FollowingFeedService feedService) {
        this.feedService = feedService;
    }

    @GetMapping
    public Result<FollowingFeedVO> list(
            @RequestParam(defaultValue = "20") @Min(1) @Max(50) int size,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) LocalDateTime beforeTime,
            @RequestParam(required = false) @Min(1) Long beforeId) {
        return Result.ok(feedService.list(size, beforeTime, beforeId));
    }
}
