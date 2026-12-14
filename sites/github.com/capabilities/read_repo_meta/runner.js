/**
 * Pure browser-native runner for github.com/read_repo_meta.
 */
(function initGitHubRepoRunner(globalScope) {
  function extractRepoFromPathname() {
    try {
      const segs = String((globalScope.location && globalScope.location.pathname) || '')
        .split('/')
        .filter(Boolean);
      if (segs.length >= 2) return `${segs[0]}/${segs[1]}`;
      return '';
    } catch {
      return '';
    }
  }

  function readRepoMeta(args = {}) {
    const starsEl = document.querySelector('#repo-stars-counter-star, button[aria-label^="Star "], a[href$="/stargazers"]');
    const forksEl = document.querySelector('#repo-network-counter, a[href$="/forks"]');
    const aboutEl = document.querySelector('.BorderGrid-cell p.f4, [data-testid="repo-description"]');
    const readmeEl = document.querySelector('article.markdown-body');
    const titleLink = document.querySelector('strong[itemprop="name"] a, #repository-container-header strong a');

    const hasLiveRepoMarker = Boolean(starsEl || forksEl || titleLink || aboutEl || readmeEl);
    const domRepoPath = titleLink
      ? String(titleLink.getAttribute('href') || '').replace(/^\/+|\/+$/g, '')
      : extractRepoFromPathname();
    const reqRepoPath = args.owner && args.repo ? `${args.owner}/${args.repo}` : '';
    const fullName = reqRepoPath || domRepoPath;

    if (!hasLiveRepoMarker || !fullName) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'exact',
        error: { code: 'EMPTY_RESULT', message: 'GitHub repository DOM markers or full_name not found' },
      };
    }

    if (reqRepoPath && domRepoPath && domRepoPath.toLowerCase() !== reqRepoPath.toLowerCase()) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'exact',
        error: {
          code: 'EMPTY_RESULT',
          message: `Current page repo (${domRepoPath}) does not match requested ${reqRepoPath}`,
        },
      };
    }

    const metaDesc = document.querySelector('meta[name="description"]');
    const description = aboutEl
      ? String(aboutEl.textContent || '').replace(/\s+/g, ' ').trim()
      : metaDesc
        ? String(metaDesc.getAttribute('content') || '').trim()
        : '';

    const topics = Array.from(document.querySelectorAll('a.topic-tag'))
      .map((a) => String(a.textContent || '').trim())
      .filter(Boolean);

    const rawStars = starsEl ? String(starsEl.getAttribute('title') || starsEl.textContent || '').replace(/\s+/g, ' ').trim() : '';
    const starsMatch = rawStars.match(/\(([^)]+)\)/) || rawStars.match(/([\d.,]+[kKmM]?)/);
    const stars = starsMatch ? starsMatch[1] : rawStars;

    const rawForks = forksEl ? String(forksEl.getAttribute('title') || forksEl.textContent || '').replace(/\s+/g, ' ').trim() : '';
    const forksMatch = rawForks.match(/([\d.,]+[kKmM]?)/);
    const forks = forksMatch ? forksMatch[1] : rawForks;

    return {
      ok: true,
      strategy_used: 'dom_extract',
      fell_back_from: [],
      match_level: 'exact',
      data: {
        full_name: fullName,
        description,
        stars,
        forks,
        topics,
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['github.com/read_repo_meta'] = { readRepoMeta };
})(typeof window !== 'undefined' ? window : globalThis);
