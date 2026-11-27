package com.gary.bilibili.video.mapper;

import com.gary.bilibili.video.vo.FollowingVideoVO;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.time.LocalDateTime;
import java.util.List;

public interface FollowingFeedMapper {

    @Select("""
            <script>
            with visible_videos as (
                select v.id, v.title, v.cover_url, v.duration, u.nickname as author_name,
                       coalesce((select min(a.create_time) from content_audit_log a
                                 where a.target_type = 'VIDEO' and a.target_id = v.id
                                   and a.previous_status in (0, 2) and a.current_status = 1),
                                v.create_time) as published_at
                from follow f
                join sys_user u on u.id = f.followed_id and u.status = 0 and u.deleted = 0
                join video v on v.user_id = u.id and v.status = 1 and v.deleted = 0
                where f.follower_id = #{viewerId} and f.status = 1
            )
            select v.id, v.title, v.cover_url, v.duration, v.author_name, v.published_at,
                   coalesce(s.view_count, 0) as view_count, coalesce(s.danmu_count, 0) as danmu_count
            from visible_videos v
            left join video_stats s on s.video_id = v.id
            <if test="beforeTime != null">
                where (v.published_at &lt; #{beforeTime}
                    or (v.published_at = #{beforeTime} and v.id &lt; #{beforeId}))
            </if>
            order by v.published_at desc, v.id desc
            limit #{limit}
            </script>
            """)
    List<FollowingVideoVO> selectPage(@Param("viewerId") long viewerId,
                                      @Param("beforeTime") LocalDateTime beforeTime,
                                      @Param("beforeId") Long beforeId,
                                      @Param("limit") int limit);
}
