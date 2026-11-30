package com.gary.bilibili.video.service;

import com.gary.bilibili.video.dto.WatchHistoryRequests;
import com.gary.bilibili.video.repository.WatchHistoryRepository;
import com.gary.bilibili.video.vo.WatchHistoryVO;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

@Service
public class WatchHistoryService {

    private static final String INITIAL_REVISION = "0";
    private final WatchHistoryRepository repository;

    public WatchHistoryService(WatchHistoryRepository repository) {
        this.repository = repository;
    }

    public List<WatchHistoryVO.Entry> recent(long userId, boolean unfinished, int limit) {
        return repository.recent(userId, unfinished, limit);
    }

    public WatchHistoryVO.State find(long userId, long videoId) {
        return repository.find(userId, videoId).orElseGet(() -> new WatchHistoryVO.State(INITIAL_REVISION, null));
    }

    public Optional<String> save(long userId, long videoId, WatchHistoryRequests.Update request) {
        String revision = UUID.randomUUID().toString();
        boolean changed = INITIAL_REVISION.equals(request.revision())
                ? repository.insert(userId, videoId, revision, request.progress(), null)
                : repository.update(userId, videoId, revision, request);
        return changed ? Optional.of(revision) : Optional.empty();
    }

    public void delete(long userId, long videoId) {
        repository.delete(userId, videoId, UUID.randomUUID().toString());
    }

    public void importLegacy(long userId, List<WatchHistoryRequests.LegacyEntry> items) {
        for (int index = 0; index < items.size(); index++) {
            var entry = items.get(index);
            // Browser records have only a recency order. Keep them behind cloud activity.
            repository.insert(userId, entry.videoId(), UUID.randomUUID().toString(), entry.progress(),
                    items.size() - index);
        }
    }
}
