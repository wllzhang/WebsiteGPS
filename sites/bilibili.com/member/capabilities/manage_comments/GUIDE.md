# Inspect and Reply to Bilibili Creator Comments (`bilibili.com/member`)

## Entry & Multi-Tab Inspection Checklist
- **Canonical URL**: `https://member.bilibili.com/platform/comment/article`
- **Two Independent Tab Dimensions** (inspect all combinations so no comment is missed):
  1. **Visibility sub-tabs (`a.link-top-item`)**: `用户可见评论` (default active) and `待精选评论` (pending comments held for review).
  2. **Content category tabs**: `视频评论` (default active) and `专栏评论`.
- **Optional Cross-Check Surface**: `https://message.bilibili.com/#/reply` surfaces cross-site reply notifications (`回复我的`) across videos, dynamics, and nested sub-replies.

## Critical DOM Trap: `.ci-title-split` vs `.reply.action a`
- Inside every `.comment-list-item` that is a reply to another user, `.ci-title` renders `<span class="ci-title-split">回复</span>` (between the commenter name and `.parent-user`).
- **NEVER** click the first element with text `"回复"` inside a comment card — that matches the non-interactive `span.ci-title-split` separator!
- Always target **`.comment-list-item .reply.action a`** inside `.ci-action` (siblings: `.like.action`, `.reply.action`, `.report.action`, `.delete.action`).

## Session & Auth Preflight
- Preflight with `GET https://api.bilibili.com/x/web-interface/nav` using `credentials: "include"` (`data.isLogin === true`).
- Unauthenticated sessions redirect to `passport.bilibili.com` or same-host `/login` (`AUTH_REQUIRED (77)`).
