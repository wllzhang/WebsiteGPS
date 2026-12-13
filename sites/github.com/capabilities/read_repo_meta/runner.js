/**
 * Pure browser-native runner for github.com/read_repo_meta.
 */
(function initGitHubRepoRunner(globalScope) {
  function readRepoMeta(args = {}) {
    const starsEl = document.querySelector('#repo-stars-counter-star');
    const forksEl = document.querySelector('#repo-network-counter');
    const aboutEl = document.querySelector('.BorderGrid-cell p.f4, [data-testid="repo-description"]');
    const titleLink = document.querySelector('strong[itemprop="name"] a, #repository-container-header strong a');
    const fullName =
      args.owner && args.repo
        ? `${args.owner}/${args.repo}`
        : titleLink
          ? String(titleLink.getAttribute('href') || '').replace(/^\/+/, '')
          : '';

    if (!fullName && !starsEl) {
      return {
        ok: false,
        strategy_used: 'dom_extract',
        fell_back_from: [],
        match_level: 'exact',
        error: { code: 'EMPTY_RESULT', message: 'GitHub repository header or counters not found' },
      };
    }

    const topics = Array.from(document.querySelectorAll('a.topic-tag'))
      .map((a) => String(a.textContent || '').trim())
      .filter(Boolean);

    return {
      ok: true,
      strategy_used: 'dom_extract',
      fell_back_from: [],
      match_level: 'exact',
      data: {
        full_name: fullName,
        description: aboutEl ? String(aboutEl.textContent || '').replace(/\s+/g, ' ').trim() : '',
        stars: starsEl ? String(starsEl.getAttribute('title') || starsEl.textContent || '').trim() : '',
        forks: forksEl ? String(forksEl.getAttribute('title') || forksEl.textContent || '').trim() : '',
        topics,
      },
    };
  }

  globalScope.__gpsRunners = globalScope.__gpsRunners || {};
  globalScope.__gpsRunners['github.com/read_repo_meta'] = { readRepoMeta };
})(typeof window !== 'undefined' ? window : globalThis);
