package com.gary.bilibili.video.controller;

import cn.dev33.satoken.stp.StpUtil;
import com.gary.bilibili.common.result.Result;
import com.gary.bilibili.video.service.WatchLaterService;
import com.gary.bilibili.video.vo.WatchLaterVO;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Positive;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@Validated
@RestController
@RequestMapping({"/video/watch-later", "/api/video/watch-later"})
public class WatchLaterController {
    private static final String ACCOUNT = "X-Watch-Later-Account";
    private final WatchLaterService watchLater;

    public WatchLaterController(WatchLaterService watchLater) {
        this.watchLater = watchLater;
    }

    @GetMapping
    public ResponseEntity<Result<WatchLaterVO.Page>> page(@RequestHeader(ACCOUNT) long expectedAccount,
            @RequestParam(required = false) @Positive Long beforeId,
            @RequestParam(defaultValue = "20") @Min(1) @Max(50) int size) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(Result.ok(watchLater.page(account(expectedAccount), beforeId, size)));
    }

    @GetMapping("/{videoId}")
    public ResponseEntity<Result<Boolean>> contains(@RequestHeader(ACCOUNT) long expectedAccount,
            @PathVariable @Positive long videoId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(Result.ok(watchLater.contains(account(expectedAccount), videoId)));
    }

    @PutMapping("/{videoId}")
    public Result<Boolean> add(@RequestHeader(ACCOUNT) long expectedAccount, @PathVariable @Positive long videoId) {
        if (!watchLater.add(account(expectedAccount), videoId)) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "该视频暂时无法加入稍后再看");
        }
        return Result.ok(true);
    }

    @DeleteMapping("/{videoId}")
    public Result<Void> remove(@RequestHeader(ACCOUNT) long expectedAccount, @PathVariable @Positive long videoId) {
        watchLater.remove(account(expectedAccount), videoId);
        return Result.ok();
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Result<Void>> handleStatus(ResponseStatusException exception) {
        return ResponseEntity.status(exception.getStatusCode()).cacheControl(CacheControl.noStore())
                .body(Result.fail(exception.getReason()));
    }

    private long account(long expectedAccount) {
        long accountId = StpUtil.getLoginIdAsLong();
        if (accountId != expectedAccount) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "登录账号已变化");
        }
        return accountId;
    }
}
