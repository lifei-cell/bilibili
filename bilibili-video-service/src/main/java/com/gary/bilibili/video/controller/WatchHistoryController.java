package com.gary.bilibili.video.controller;

import cn.dev33.satoken.stp.StpUtil;
import com.gary.bilibili.common.result.Result;
import com.gary.bilibili.video.dto.WatchHistoryRequests;
import com.gary.bilibili.video.service.WatchHistoryService;
import com.gary.bilibili.video.vo.WatchHistoryVO;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Positive;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

@Validated
@RestController
@RequestMapping({"/video/history", "/api/video/history"})
public class WatchHistoryController {

    private static final String ACCOUNT_HEADER = "X-Watch-History-Account";
    private final WatchHistoryService history;

    public WatchHistoryController(WatchHistoryService history) {
        this.history = history;
    }

    @GetMapping
    public ResponseEntity<Result<List<WatchHistoryVO.Entry>>> recent(@RequestHeader(ACCOUNT_HEADER) long account,
            @RequestParam(defaultValue = "false") boolean unfinished,
            @RequestParam(defaultValue = "100") @Min(1) @Max(100) int limit) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(Result.ok(history.recent(account(account), unfinished, limit)));
    }

    @GetMapping("/{videoId}")
    public ResponseEntity<Result<WatchHistoryVO.State>> find(@RequestHeader(ACCOUNT_HEADER) long account,
                                                            @PathVariable @Positive long videoId) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(Result.ok(history.find(account(account), videoId)));
    }

    @PutMapping("/{videoId}")
    public Result<String> save(@RequestHeader(ACCOUNT_HEADER) long account, @PathVariable @Positive long videoId,
                               @RequestBody @Valid WatchHistoryRequests.Update request) {
        return Result.ok(history.save(account(account), videoId, request).orElseThrow(() ->
                new ResponseStatusException(HttpStatus.CONFLICT, "观看进度已变化，请重新打开视频")));
    }

    @DeleteMapping("/{videoId}")
    public Result<Void> delete(@RequestHeader(ACCOUNT_HEADER) long account, @PathVariable @Positive long videoId) {
        history.delete(account(account), videoId);
        return Result.ok();
    }

    @PostMapping("/import")
    public Result<Void> importLegacy(@RequestHeader(ACCOUNT_HEADER) long account,
                                     @RequestBody @Valid WatchHistoryRequests.Import request) {
        history.importLegacy(account(account), request.items());
        return Result.ok();
    }

    @ExceptionHandler(ResponseStatusException.class)
    public ResponseEntity<Result<Void>> handleStatus(ResponseStatusException exception) {
        return ResponseEntity.status(exception.getStatusCode()).cacheControl(CacheControl.noStore())
                .body(Result.fail(exception.getReason()));
    }

    private long account(long expectedAccount) {
        long accountId = StpUtil.getLoginIdAsLong();
        if (expectedAccount != accountId) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "登录账号已变化");
        }
        return accountId;
    }
}
