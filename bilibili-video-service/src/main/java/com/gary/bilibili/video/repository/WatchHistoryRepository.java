package com.gary.bilibili.video.repository;

import com.gary.bilibili.video.dto.WatchHistoryRequests;
import com.gary.bilibili.video.vo.WatchHistoryVO;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Optional;

@Repository
public class WatchHistoryRepository {

    private final JdbcTemplate jdbc;

    public WatchHistoryRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<WatchHistoryVO.Entry> recent(long userId, boolean unfinished, int limit) {
        return jdbc.query("""
                select v.id, v.title, coalesce(v.cover_url, '') as cover_url,
                       coalesce(u.nickname, '') as author_name, h.position_ms, h.duration_ms, h.completed
                from user_watch_history h
                join video v on v.id = h.video_id and v.status = 1 and v.deleted = 0
                left join sys_user u on u.id = v.user_id
                where h.user_id = ? and h.duration_ms > 0
                  and (? = false or (h.completed = false and h.position_ms > 0 and h.position_ms < h.duration_ms))
                order by h.updated_at desc, h.video_id desc
                limit ?
                """, (row, index) -> new WatchHistoryVO.Entry(row.getLong("id"), row.getString("title"),
                row.getString("cover_url"), row.getString("author_name"), progress(row)), userId, unfinished, limit);
    }

    public Optional<WatchHistoryVO.State> find(long userId, long videoId) {
        return jdbc.query("""
                select h.revision, h.position_ms, h.duration_ms, h.completed
                from user_watch_history h
                join video v on v.id = h.video_id and v.status = 1 and v.deleted = 0
                where h.user_id = ? and h.video_id = ?
                """, (row, index) -> new WatchHistoryVO.State(row.getString("revision"),
                row.getInt("duration_ms") == 0 ? null : progress(row)), userId, videoId).stream().findFirst();
    }

    public boolean insert(long userId, long videoId, String revision, WatchHistoryRequests.Progress progress,
                          Integer legacyOrder) {
        try {
            return jdbc.update("""
                    insert into user_watch_history
                        (user_id, video_id, revision, position_ms, duration_ms, completed, updated_at)
                    select ?, id, ?, ?, ?, ?, coalesce(timestampadd(microsecond, ?, '1970-01-01 00:00:00'),
                                                       current_timestamp(6))
                    from video where id = ? and status = 1 and deleted = 0
                    """, userId, revision, progress.positionMs(), progress.durationMs(), progress.completed(),
                    legacyOrder, videoId) == 1;
        } catch (DuplicateKeyException conflict) {
            return false;
        }
    }

    public boolean update(long userId, long videoId, String revision, WatchHistoryRequests.Update request) {
        var progress = request.progress();
        return jdbc.update("""
                update user_watch_history h
                join video v on v.id = h.video_id and v.status = 1 and v.deleted = 0
                set h.revision = ?, h.position_ms = ?, h.duration_ms = ?, h.completed = ?,
                    h.updated_at = current_timestamp(6)
                where h.user_id = ? and h.video_id = ? and h.revision = ?
                """, revision, progress.positionMs(), progress.durationMs(), progress.completed(),
                userId, videoId, request.revision()) == 1;
    }

    public void delete(long userId, long videoId, String revision) {
        jdbc.update("""
                insert into user_watch_history (user_id, video_id, revision, position_ms, duration_ms, completed)
                select ?, id, ?, 0, 0, false from video where id = ?
                on duplicate key update revision = if(user_watch_history.duration_ms = 0,
                                                     user_watch_history.revision, ?),
                                        position_ms = 0, duration_ms = 0, completed = false
                """, userId, revision, videoId, revision);
    }

    private static WatchHistoryVO.Progress progress(ResultSet row) throws SQLException {
        return new WatchHistoryVO.Progress(row.getInt("position_ms"), row.getInt("duration_ms"),
                row.getBoolean("completed"));
    }
}
