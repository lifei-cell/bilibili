package com.gary.bilibili.video.repository;

import com.gary.bilibili.video.vo.WatchLaterVO;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public class WatchLaterRepository {
    private final JdbcTemplate jdbc;

    public WatchLaterRepository(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public List<Row> page(long userId, long upperId, int limit) {
        return jdbc.query("""
                select w.id, v.id as video_id, v.title, v.cover_url, coalesce(u.nickname, '') as author_name, v.duration
                from user_watch_later w
                join video v on v.id = w.video_id and v.status = 1 and v.deleted = 0
                left join sys_user u on u.id = v.user_id
                where w.user_id = ? and w.id <= ?
                order by w.id desc
                limit ?
                """, (row, index) -> new Row(row.getLong("id"), new WatchLaterVO.Entry(row.getLong("video_id"),
                row.getString("title"), row.getString("cover_url"), row.getString("author_name"),
                row.getInt("duration"))), userId, upperId, limit);
    }

    public boolean contains(long userId, long videoId) {
        return Boolean.TRUE.equals(jdbc.queryForObject("""
                select exists(select 1 from user_watch_later w
                    join video v on v.id = w.video_id and v.status = 1 and v.deleted = 0
                    where w.user_id = ? and w.video_id = ?)
                """, Boolean.class, userId, videoId));
    }

    public void add(long userId, long videoId) {
        jdbc.update("""
                insert into user_watch_later (user_id, video_id)
                select ?, id from video where id = ? and status = 1 and deleted = 0
                on duplicate key update video_id = user_watch_later.video_id
                """, userId, videoId);
    }

    public void remove(long userId, long videoId) {
        jdbc.update("delete from user_watch_later where user_id = ? and video_id = ?", userId, videoId);
    }

    public record Row(long id, WatchLaterVO.Entry entry) {
    }
}
