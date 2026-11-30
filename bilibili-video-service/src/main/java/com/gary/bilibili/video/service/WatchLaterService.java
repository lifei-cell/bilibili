package com.gary.bilibili.video.service;

import com.gary.bilibili.video.repository.WatchLaterRepository;
import com.gary.bilibili.video.vo.WatchLaterVO;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class WatchLaterService {
    private final WatchLaterRepository repository;

    public WatchLaterService(WatchLaterRepository repository) {
        this.repository = repository;
    }

    public WatchLaterVO.Page page(long userId, Long beforeId, int size) {
        long upperId = beforeId == null ? Long.MAX_VALUE : beforeId - 1;
        var rows = repository.page(userId, upperId, size + 1);
        String cursor = rows.size() > size ? Long.toString(rows.get(size - 1).id()) : null;
        return new WatchLaterVO.Page(rows.stream().limit(size).map(WatchLaterRepository.Row::entry).toList(), cursor);
    }

    public boolean contains(long userId, long videoId) {
        return repository.contains(userId, videoId);
    }

    @Transactional
    public boolean add(long userId, long videoId) {
        repository.add(userId, videoId);
        return repository.contains(userId, videoId);
    }

    public void remove(long userId, long videoId) {
        repository.remove(userId, videoId);
    }
}
