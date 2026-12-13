import { sharedFunctions, useStore } from '../stores';
import { createWebHistory, createRouter } from 'vue-router';
import NProgress from 'nprogress';
import 'nprogress/nprogress.css';
import { Message } from '@arco-design/web-vue';

const routes = [
  { path: '/security/', name: 'security', redirect: { name: 'settings', query: { tab: 'security' } } },
  { path: '/security/approve', name: 'security-approve', component: () => import('../views/security/Approve.vue'), meta: { title: '管理操作确认', requireLogin: true, blockImpersonation: true } },
  {
    path: '/security/issuance',
    name: 'security-issuance',
    meta: { requireLogin: true, blockImpersonation: true },
    redirect: () => {
      const store = useStore();
      if (store.security?.session_scope === 'impersonation') {
        return { name: 'index' };
      }
      if (
        store.security?.needs_certificate_issuance ||
        (store.security?.pending_issuance_count || 0) > 0 ||
        (store.security?.pending_sign_requests_count || 0) > 0 ||
        (store.security?.signed_issuance_ready_count || 0) > 0
      ) {
        setTimeout(() => sharedFunctions.openIssuanceModal(), 0);
      }
      return { name: 'index' };
    },
  },
  { path: '/security/impersonate', name: 'security-impersonate', component: () => import('../views/security/Impersonate.vue'), meta: { title: '临时代登录', requireLogin: true } },
  {
    path: '/2026/',
    name: '2026',
    component: () => import('../views/2026.vue'),
    meta: {
      title: '2026 狂欢节',
    },
  },
  {
    path: '/',
    name: 'index',
    component: () => import('../views/index.vue'),
    meta: {
      title: '首页',
      showBack: false,
    },
  },
  {
    path: '/article/:id/',
    name: 'article',
    component: () => import('../views/article.vue'),
    meta: {
      title: '文章详情',
    },
  },
  {
    path: '/moment/:id/',
    name: 'moment',
    component: () => import('../views/moment.vue'),
    meta: {
      title: '动态详情',
    },
  },
  {
    path: '/post/:id/',
    name: 'post',
    component: () => import('../views/post.vue'),
    meta: {
      title: '帖子截图',
    },
  },
  {
    path: '/edit/',
    name: 'edit',
    component: () => import('../views/edit.vue'),
    meta: {
      title: '编辑帖子',
      requireLogin: true,
    },
  },
  {
    path: '/register/',
    name: 'register',
    component: () => import('../views/security/Register.vue'),
    meta: {
      title: '注册',
      requireUnLogin: true,
    },
  },
  {
    path: '/login/',
    name: 'login',
    component: () => import('../views/security/Login.vue'),
    meta: {
      title: '登录',
      requireUnLogin: true,
    },
  },
  {
    path: '/settings/',
    name: 'settings',
    component: () => import('../views/settings.vue'),
    meta: {
      title: '设置',
      requireLogin: true,
    },
  },
  {
    path: '/email/',
    name: 'email',
    component: () => import('../views/security/Email.vue'),
    meta: {
      title: '绑定邮箱',
      requireLogin: true,
      blockImpersonation: true,
    },
  },
  {
    path: '/admin/',
    name: 'admin',
    component: () => import('../views/admin.vue'),
    children: [
      { path: 'file/', name: 'admin-file', component: () => import('../views/admin/file_list.vue'), meta: { title: '文件仓管', permissions: ['base_admin', 'admin_file'] } },
      { path: 'video/', name: 'admin-video', component: () => import('../views/admin/video_list.vue'), meta: { title: '视频管理', permissions: ['base_admin', 'admin_image'] } },
      {
        path: 'report/',
        name: 'admin-report',
        component: () => import('../views/admin/report_list.vue'),
        meta: {
          title: '举报',
          permissions: ['base_admin', 'admin_report'],
        },
      },
      {
        path: 'user/',
        name: 'admin-user',
        component: () => import('../views/admin/user_list.vue'),
        meta: {
          title: '用户列表',
          permissions: ['base_admin', 'admin_user'],
        },
      },
      {
        path: 'user/:id/',
        name: 'admin-user-detail',
        component: () => import('../views/admin/user_detail.vue'),
        meta: {
          title: '用户管理',
          permissions: ['base_admin', 'admin_user'],
        },
      },
      {
        path: 'role/',
        name: 'admin-role',
        component: () => import('../views/admin/role_list.vue'),
        meta: {
          title: '角色列表',
          permissions: ['base_admin', 'admin_role'],
        },
      },
      {
        path: 'role/:id/',
        name: 'admin-role-detail',
        component: () => import('../views/admin/role_detail.vue'),
        meta: {
          title: '角色管理',
          permissions: ['base_admin', 'admin_role'],
        },
      },
      {
        path: 'post/',
        name: 'admin-post',
        component: () => import('../views/admin/post_list.vue'),
        meta: {
          title: '帖子列表',
          permissions: ['base_admin', 'admin_forum'],
        },
      },
      {
        path: 'post/:id/',
        name: 'admin-post-detail',
        component: () => import('../views/admin/post_detail.vue'),
        meta: {
          title: '帖子管理',
          permissions: [],
        },
      },
      {
        path: 'comment/',
        name: 'admin-comment',
        component: () => import('../views/admin/comment_list.vue'),
        meta: {
          title: '评论列表',
          permissions: ['base_admin', 'admin_forum'],
        },
      },
      {
        path: 'comment/:id/',
        name: 'admin-comment-detail',
        component: () => import('../views/admin/comment_detail.vue'),
        meta: {
          title: '评论管理',
          permissions: [],
        },
      },
      {
        path: 'image/',
        name: 'admin-image',
        component: () => import('../views/admin/image_list.vue'),
        meta: {
          title: '图片列表',
          permissions: ['base_admin', 'admin_image'],
        },
      },
    ],
    meta: {
      title: '管理',
      requireLogin: true,
      permissions: ['base_admin'],
    },
  },
  {
    path: '/alumni/',
    name: 'alumni',
    component: () => import('../views/alumni.vue'),
    meta: {
      title: '校友墙',
    },
  },
  {
    path: '/about/',
    name: 'about',
    component: () => import('../views/about.vue'),
    meta: {
      title: '关于瓜田',
    },
  },
  {
    path: '/role/:id/',
    name: 'role',
    component: () => import('../views/role.vue'),
    meta: {
      title: '角色详情',
    },
  },
  {
    path: '/zero-width/',
    name: 'zero',
    component: () => import('../views/zero.vue'),
    meta: {
      title: '文本暗水印',
      requireLogin: true,
      permissions: ['base_admin'],
    },
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('../views/404.vue'),
    meta: {
      title: '404',
    },
  },
];

export const router = createRouter({
  history: createWebHistory(),
  routes,
});

const CHUNK_RELOAD_KEY = 'shou_chunk_reload_target';
let pendingTarget = '';

function isChunkLoadError(error: unknown): boolean {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error ?? '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|Expected a JavaScript module script/i.test(
    text
  );
}

function recoverFromChunkError(targetPath?: string): boolean {
  if (typeof window === 'undefined') return false;
  const target = targetPath || pendingTarget || window.location.pathname + window.location.search + window.location.hash;
  try {
    if (sessionStorage.getItem(CHUNK_RELOAD_KEY) !== target) {
      sessionStorage.setItem(CHUNK_RELOAD_KEY, target);
      window.location.assign(target);
      return true;
    }
  } catch {
    // Ignore storage restriction and fall through to manual refresh notice.
  }
  return false;
}

NProgress.configure({
  showSpinner: false,
});

router.beforeEach((to, _from, next) => {
  NProgress.start();
  pendingTarget = to.fullPath;
  sharedFunctions.checkExpired();
  const store = useStore();
  if (to.meta.requireLogin && !store.loggedIn) {
    const safeNext = to.fullPath.split('#')[0] || '/';
    next({ name: 'login', query: to.name === 'login' ? undefined : { next: safeNext } });
    return;
  }
  if (to.meta.blockImpersonation && store.security?.session_scope === 'impersonation') {
    Message.error('临时代登录会话不支持此安全操作');
    next({ name: 'index' });
    return;
  }
  if (Array.isArray(to.meta.permissions)) {
    const perms = store.permission as Record<string, unknown> | null | undefined;
    for (const permission of to.meta.permissions) {
      if (!perms || !perms[permission]) {
        Message.error('您没有权限访问此页面');
        next({ name: 'security' });
        return;
      }
    }
  }
  if (to.meta.requireUnLogin && store.loggedIn) {
    next({ name: 'index' });
    return;
  }
  next();
});

router.afterEach((to, from) => {
  NProgress.done();
  pendingTarget = '';
  try {
    sessionStorage.removeItem(CHUNK_RELOAD_KEY);
  } catch {
    // Ignore storage errors.
  }
  if (to.name !== from.name) {
    sharedFunctions.scrollTop();
  }
  if (to.meta.title) {
    window.document.title = `${to.meta.title} - shou瓜田`;
  } else {
    window.document.title = 'shou瓜田';
  }
});

router.onError((error, to) => {
  NProgress.done();
  if (isChunkLoadError(error) && !recoverFromChunkError(to?.fullPath)) {
    Message.error('页面资源已更新，请刷新页面重试');
  }
});

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', event => {
    NProgress.done();
    if (recoverFromChunkError()) {
      event.preventDefault();
    }
  });
}

export default router;
