package com.gary.bilibili.user.controller;

import cn.dev33.satoken.stp.StpUtil;
import com.gary.bilibili.common.result.Result;
import com.gary.bilibili.user.service.NotificationService;
import com.gary.bilibili.user.vo.NotificationPageVO;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Pattern;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDateTime;

@Validated
@RestController
@RequestMapping({"/user/notifications", "/api/user/notifications"})
public class NotificationController {
    private static final String ACCOUNT_HEADER = "X-Notification-Account";
    private final NotificationService service;

    public NotificationController(NotificationService service) {
        this.service = service;
    }

    @GetMapping
    public ResponseEntity<Result<NotificationPageVO>> list(
            @RequestParam(defaultValue = "reply") @Pattern(regexp = "reply|review") String type,
            @RequestParam(defaultValue = "20") @Min(1) @Max(50) int size,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) LocalDateTime beforeTime,
            @RequestParam(required = false) @Min(1) Long beforeId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(Result.ok(service.list(type, size, beforeTime, beforeId)));
    }

    @GetMapping("/unread-count")
    public ResponseEntity<Result<Long>> countUnread() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(Result.ok(service.countUnread()));
    }

    @PutMapping("/read-all")
    public ResponseEntity<Result<Void>> markAllRead(@RequestHeader(ACCOUNT_HEADER) long expectedAccount) {
        long userId = StpUtil.getLoginIdAsLong();
        if (userId != expectedAccount) {
            return ResponseEntity.status(HttpStatus.CONFLICT).body(Result.fail("登录账号已变化"));
        }
        service.markAllRead(userId);
        return ResponseEntity.ok(Result.ok());
    }

    @PutMapping("/{type}/{sourceId}/read")
    public Result<Void> markRead(@PathVariable @Pattern(regexp = "reply|review") String type,
                                 @PathVariable @Min(1) long sourceId) {
        service.markRead(type, sourceId);
        return Result.ok();
    }
}
