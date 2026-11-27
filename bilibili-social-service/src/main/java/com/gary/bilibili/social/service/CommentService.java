package com.gary.bilibili.social.service;

import com.gary.bilibili.social.dto.CommentCreateDTO;
import com.gary.bilibili.social.model.CommentPage;
import com.gary.bilibili.social.vo.CommentCreateVO;
import com.gary.bilibili.social.vo.CommentListVO;

public interface CommentService {

    CommentCreateVO create(CommentCreateDTO request);

    CommentPage getList(Long videoId, Integer page, Integer size, String sort);

    CommentListVO getThread(Long videoId, Long commentId);

    void delete(Long commentId);
}
