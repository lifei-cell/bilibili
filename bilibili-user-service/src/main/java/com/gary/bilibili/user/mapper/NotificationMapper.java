package com.gary.bilibili.user.mapper;

import com.gary.bilibili.user.vo.NotificationItemVO;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.time.LocalDateTime;
import java.util.List;

public interface NotificationMapper {

    @Select("""
            <script>
            with my_threads as (
                select case when parent_id = 0 then id else parent_id end as thread_id,
                       min(id) as first_comment_id
                from comment
                where user_id = #{userId} and status = 0 and deleted = 0
                group by case when parent_id = 0 then id else parent_id end
            )
            select r.id, r.video_id, v.title as video_title, u.nickname as actor_name,
                   left(r.content, 200) as body, r.create_time as created_at
            from my_threads t
            join comment p on p.id = t.thread_id and p.parent_id = 0 and p.status = 0 and p.deleted = 0
            join sys_user parent_author on parent_author.id = p.user_id and parent_author.deleted = 0
            join comment r on r.parent_id = p.id and r.video_id = p.video_id and r.status = 0 and r.deleted = 0
            join video v on v.id = r.video_id and v.status = 1 and v.deleted = 0
            join sys_user u on u.id = r.user_id and u.status = 0 and u.deleted = 0
            where r.user_id != #{userId}
              and ((r.reply_to_id = #{userId} and t.first_comment_id &lt; r.id)
                   or (r.reply_to_id = 0 and p.user_id = #{userId}))
            <if test="beforeTime != null">
                and (r.create_time &lt; #{beforeTime}
                     or (r.create_time = #{beforeTime} and r.id &lt; #{beforeId}))
            </if>
            order by r.create_time desc, r.id desc
            limit #{limit}
            </script>
            """)
    List<NotificationItemVO> selectReplies(@Param("userId") long userId, @Param("beforeTime") LocalDateTime beforeTime,
                                            @Param("beforeId") Long beforeId, @Param("limit") int limit);

    @Select("""
            <script>
            select a.id, v.id as video_id, v.title as video_title, a.remark as body,
                   a.current_status as review_status, a.create_time as created_at
            from video v
            join content_audit_log a on a.target_type = 'VIDEO' and a.target_id = v.id
            where v.user_id = #{userId} and v.deleted = 0
              and a.action in ('APPROVE', 'REJECT') and a.current_status in (1, 2)
            <if test="beforeTime != null">
                and (a.create_time &lt; #{beforeTime}
                     or (a.create_time = #{beforeTime} and a.id &lt; #{beforeId}))
            </if>
            order by a.create_time desc, a.id desc
            limit #{limit}
            </script>
            """)
    List<NotificationItemVO> selectReviews(@Param("userId") long userId, @Param("beforeTime") LocalDateTime beforeTime,
                                             @Param("beforeId") Long beforeId, @Param("limit") int limit);
}
