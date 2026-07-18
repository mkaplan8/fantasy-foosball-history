const summaryNodes = {
  years: document.querySelector('#league-years'),
  summary: document.querySelector('#league-summary'),
  championCount: document.querySelector('#champion-count'),
  mostDecorated: document.querySelector('#most-decorated'),
};

const recordGrid = document.querySelector('#record-grid');
const championshipSummary = document.querySelector('#championship-summary');
const championshipList = document.querySelector('#championship-list');
const sackoSummary = document.querySelector('#sacko-summary');
const sackoList = document.querySelector('#sacko-list');
const seasonGrid = document.querySelector('#season-grid');
const seasonDetailTitle = document.querySelector('#season-detail-title');
const seasonStatGrid = document.querySelector('#season-stat-grid');
const seasonStandings = document.querySelector('#season-standings');
const championGrid = document.querySelector('#champion-grid');
const managerGrid = document.querySelector('#manager-grid');
const finishChart = document.querySelector('#finish-chart');
const managerChartTitle = document.querySelector('#manager-chart-title');
const managerChartButtons = document.querySelectorAll('[data-manager-chart]');
const historyViewButtons = document.querySelectorAll('[data-history-view]');
const historyPanels = document.querySelectorAll('[data-history-panel]');
const profileOwnerName = document.querySelector('#profile-owner-name');
const profileSummary = document.querySelector('#profile-summary');
const profileSeasons = document.querySelector('#profile-seasons');
const compareA = document.querySelector('#compare-a');
const compareB = document.querySelector('#compare-b');
const comparisonSummary = document.querySelector('#comparison-summary');
const comparisonHeadToHead = document.querySelector('#comparison-head-to-head');
const comparisonOverlap = document.querySelector('#comparison-overlap');
const draftTitle = document.querySelector('#draft-title');
const draftSummary = document.querySelector('#draft-summary');
const draftBoard = document.querySelector('#draft-board');
const draftSelector = document.querySelector('#draft-selector');
const draftTendencies = document.querySelector('#draft-tendencies');
const draftAnalyticsScope = document.querySelector('#draft-analytics-scope');
const draftRoiSummary = document.querySelector('#draft-roi-summary');
const draftManagerRoi = document.querySelector('#draft-manager-roi');
const draftSteals = document.querySelector('#draft-steals');
const draftBusts = document.querySelector('#draft-busts');
const draftChampionBuilds = document.querySelector('#draft-champion-builds');
const draftCapturedValue = document.querySelector('#draft-captured-value');
const draftTradedFor = document.querySelector('#draft-traded-for');
const draftPostDraftAdds = document.querySelector('#draft-post-draft-adds');
const draftTradedAway = document.querySelector('#draft-traded-away');
const tradeImpactSummary = document.querySelector('#trade-impact-summary');
const tradeManagerLedger = document.querySelector('#trade-manager-ledger');
const tradeBest = document.querySelector('#trade-best');
const tradeWorst = document.querySelector('#trade-worst');
const refreshButton = document.querySelector('#refresh-button');
const apiBases = [
  'http://127.0.0.1:8002',
  'http://127.0.0.1:8001',
];
const DRAFT_ANALYTICS_START_YEAR = 2022;
const DRAFT_ANALYTICS_END_YEAR = 2025;
const routeParams = new URLSearchParams(window.location.search);
let currentData = null;
let selectedOwner = routeParams.get('owner');
let selectedYear = routeParams.get('year');
let selectedDraftYear = routeParams.get('year');
let selectedDraftRound = Number(routeParams.get('round')) || 1;
let selectedDraftAnalyticsScope = routeParams.get('draftScope') || routeParams.get('year') || String(DRAFT_ANALYTICS_END_YEAR);
let managerChartMode = 'averageFinish';
let historyViewMode = 'championships';
let showAllDraftYears = false;

function ensureNavLinks() {
  const nav = document.querySelector('.site-nav');
  if (!nav) {
    return;
  }

  ensureNavLink(nav, 'history.html', 'History', 'records.html');
  ensureNavLink(nav, 'drafts.html', 'Drafts', 'records.html');
  ensureNavLink(nav, 'draft-analytics.html', 'Draft Analytics', 'records.html');
}

function ensureNavLink(nav, href, label, beforeHref) {
  if (nav.querySelector(`a[href="${href}"]`)) {
    return;
  }

  const beforeLink = nav.querySelector(`a[href="${beforeHref}"]`);
  const link = document.createElement('a');
  link.href = href;
  link.textContent = label;

  if (beforeLink) {
    nav.insertBefore(link, beforeLink);
    return;
  }

  nav.appendChild(link);
}

async function loadData() {
  let data;

  try {
    data = await fetchStaticHistory();
  } catch (error) {
    data = await fetchLeagueHistory();
  }
  currentData = data;
  selectedOwner = selectedOwner || data.champions?.[0]?.owner || data.ownerProfiles?.[0]?.owner || null;
  selectedYear = selectedYear || data.seasons?.[0]?.year || null;

  if (summaryNodes.years) summaryNodes.years.textContent = `${data.summary.seasons} seasons`;
  if (summaryNodes.summary) summaryNodes.summary.textContent = data.summary.tagline;
  if (summaryNodes.championCount) summaryNodes.championCount.textContent = `${data.summary.championCount} different champions`;
  if (summaryNodes.mostDecorated) summaryNodes.mostDecorated.textContent = data.summary.mostDecorated;

  renderRecords(data.leagueRecords || []);
  renderChampionshipHistory(data.championshipHistory);
  renderSackoHistory(data.sackoHistory);
  renderSeasons(data.seasons);
  renderSeasonDetail(data.seasonDetails || [], selectedYear);
  renderChampions(data.champions || getChampionTotals(data.seasons));
  renderManagers(data.ownerProfiles || []);
  renderManagerChart(data.ownerProfiles || [], data.playoffVictories || []);
  renderHistoryView();
  renderDrafts(data.draftHistory);
  renderDraftTendencies(data.draftHistory);
  renderDraftRoi(data.draftHistory);
  renderOwnerProfile(data.ownerProfiles || [], selectedOwner);
  renderComparison(data.ownerProfiles || []);
}

async function fetchStaticHistory() {
  const response = await fetch('./data/league-history.json');
  if (!response.ok) {
    throw new Error(`Static league history failed with status ${response.status}`);
  }

  return response.json();
}

async function fetchLeagueHistory() {
  let lastError;

  for (const baseUrl of apiBases) {
    try {
      const url = `${baseUrl}/api/league-history`;
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`League history API failed with status ${response.status}`);
      }

      return response.json();
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError;
}

async function refreshHistoryCache() {
  let lastError;

  if (!refreshButton) {
    return null;
  }

  refreshButton.disabled = true;
  refreshButton.textContent = 'Refreshing cache...';

  try {
    for (const baseUrl of apiBases) {
      try {
        const response = await fetch(`${baseUrl}/api/league-history/cache?max_workers=4`, {
          method: 'POST',
        });
        if (!response.ok) {
          throw new Error(`League history cache failed with status ${response.status}`);
        }

        return response.json();
      } catch (error) {
        lastError = error;
      }
    }

    throw lastError;
  } finally {
    refreshButton.disabled = false;
    refreshButton.textContent = 'Refresh history cache';
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function selectOwner(ownerName) {
  selectedOwner = ownerName;
  renderChampions(currentData.champions || getChampionTotals(currentData.seasons));
  renderManagers(currentData.ownerProfiles || []);
  renderManagerChart(currentData.ownerProfiles || [], currentData.playoffVictories || []);
  renderOwnerProfile(currentData.ownerProfiles || [], selectedOwner);
  renderComparison(currentData.ownerProfiles || []);

  const ownerProfile = document.querySelector('#owner-profile');
  if (ownerProfile) {
    ownerProfile.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }

  window.location.href = `managers.html?owner=${encodeURIComponent(ownerName)}`;
}

function renderChampionshipHistory(history) {
  if (!championshipSummary || !championshipList) {
    return;
  }

  if (!history?.matchups?.length) {
    championshipSummary.innerHTML = '<p class="empty-state">Championship history will appear after the ESPN cache is populated.</p>';
    championshipList.innerHTML = '';
    return;
  }

  const mostFinals = history.summary.mostFinalsAppearances?.[0];
  const mostRunnerUps = history.summary.mostRunnerUpFinishes?.[0];
  championshipSummary.innerHTML = `
    ${renderChampionshipSummaryCard('Most finals', mostFinals?.manager, mostFinals ? `${mostFinals.appearances} appearances` : '—')}
    ${renderChampionshipSummaryCard('Most runner-up finishes', mostRunnerUps?.manager, mostRunnerUps ? `${mostRunnerUps.runnerUpFinishes} finishes` : '—')}
    ${renderChampionshipSummaryCard('Best champion', history.summary.bestChampion?.manager, history.summary.bestChampion ? `${history.summary.bestChampion.pointsFor} PF · ${history.summary.bestChampion.year}` : '—')}
    ${renderChampionshipSummaryCard('Most recent champion', history.summary.mostRecentChampion?.manager, history.summary.mostRecentChampion ? `${history.summary.mostRecentChampion.team} · ${history.summary.mostRecentChampion.year}` : '—')}
  `;
  championshipList.innerHTML = history.matchups
    .map(
      (matchup) => `
        <article class="championship-card">
          <div class="championship-card__year">${escapeHtml(matchup.year)}</div>
          ${renderChampionshipTeam('Champion', matchup.champion)}
          ${renderChampionshipTeam('Runner-up', matchup.runnerUp)}
        </article>
      `
    )
    .join('');
}

function renderSackoHistory(history) {
  if (!sackoSummary || !sackoList) {
    return;
  }

  if (!history?.entries?.length) {
    sackoSummary.innerHTML = '<p class="empty-state">Sacko history will appear after the ESPN cache is populated.</p>';
    sackoList.innerHTML = '';
    return;
  }

  const mostLast = history.summary.mostLastPlaceFinishes?.[0];
  sackoSummary.innerHTML = `
    ${renderChampionshipSummaryCard('Most last-place finishes', mostLast?.manager, mostLast ? `${mostLast.lastPlaceFinishes} finishes` : '—')}
    ${renderChampionshipSummaryCard('Most recent last place', history.summary.mostRecentLastPlace?.manager, history.summary.mostRecentLastPlace ? `${history.summary.mostRecentLastPlace.team} · ${history.summary.mostRecentLastPlace.year}` : '—')}
    ${renderChampionshipSummaryCard('Worst last-place record', history.summary.worstRecord?.manager, history.summary.worstRecord ? `${formatRecord(history.summary.worstRecord)} · ${history.summary.worstRecord.year}` : '—')}
    ${renderChampionshipSummaryCard('Lowest Sacko PF', history.summary.lowestPoints?.manager, history.summary.lowestPoints ? `${history.summary.lowestPoints.pointsFor} PF · ${history.summary.lowestPoints.year}` : '—')}
  `;
  sackoList.innerHTML = history.entries
    .map(
      (entry) => `
        <article class="sacko-card">
          <div class="sacko-card__year">${escapeHtml(entry.year)}</div>
          <div class="sacko-card__body">
            <button type="button" data-owner="${escapeHtml(entry.team.manager || '')}">${escapeHtml(entry.team.manager || 'Unknown')}</button>
            <strong>${escapeHtml(entry.team.team)}</strong>
            <small>${escapeHtml(formatRecord(entry.team))} · ${escapeHtml(entry.team.pointsFor)} PF · #${escapeHtml(entry.team.finalStanding)}</small>
          </div>
        </article>
      `
    )
    .join('');
}

function renderChampionshipSummaryCard(label, manager, value) {
  return `
    <article class="championship-summary-card">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(manager || '—')}</strong>
      <small>${escapeHtml(value)}</small>
    </article>
  `;
}

function renderChampionshipTeam(label, team) {
  if (!team) {
    return '';
  }

  return `
    <div class="championship-team">
      <span>${escapeHtml(label)}</span>
      <button type="button" data-owner="${escapeHtml(team.manager || '')}">${escapeHtml(team.manager || 'Unknown')}</button>
      <strong>${escapeHtml(team.team)}</strong>
      <small>${escapeHtml(formatRecord(team))} · ${escapeHtml(team.pointsFor)} PF</small>
    </div>
  `;
}

function renderRecords(records) {
  if (!recordGrid) {
    return;
  }

  recordGrid.innerHTML = records.length
    ? records
        .map(
          (record) => `
            <article class="record-card">
              <div class="record-card__meta">${escapeHtml(record.title)} · ${escapeHtml(record.year)}</div>
              <h3>${escapeHtml(record.value)}</h3>
              <strong>${escapeHtml(record.manager || 'Unknown')}</strong>
              <p>${escapeHtml(record.team)}</p>
              <small>${escapeHtml(record.note)}</small>
            </article>
          `
        )
        .join('')
    : '<p class="empty-state">League records will appear after the ESPN cache is populated.</p>';
}

function renderSeasons(seasons) {
  if (!seasonGrid) {
    return;
  }

  seasonGrid.innerHTML = seasons
    .map(
      (season) => {
        const championOwner = season.championOwner || season.champion;
        const runnerUp = season.runnerUpOwner
          ? `${season.runnerUpOwner} (${season.runnerUp})`
          : season.runnerUp;

        return `
          <article class="season-card">
            <div class="season-card__meta">Season ${escapeHtml(season.year)}</div>
            <h3>${escapeHtml(season.champion)}</h3>
            <p>Manager: ${escapeHtml(championOwner)}</p>
            <div class="season-card__tag">Runner-up: ${escapeHtml(runnerUp)}</div>
            <button class="season-card__button" type="button" data-year="${escapeHtml(season.year)}">View standings</button>
          </article>
        `;
      }
    )
    .join('');
}

function renderSeasonDetail(details, year) {
  if (!seasonDetailTitle || !seasonStatGrid || !seasonStandings) {
    return;
  }

  const detail = details.find((item) => String(item.year) === String(year)) || details[0];

  if (!detail) {
    seasonDetailTitle.textContent = 'Season standings';
    seasonStatGrid.innerHTML = '<p class="empty-state">Season details will appear after the ESPN cache is populated.</p>';
    seasonStandings.innerHTML = '';
    return;
  }

  selectedYear = detail.year;
  seasonDetailTitle.textContent = `${detail.year} standings`;
  seasonStatGrid.innerHTML = `
    ${renderSeasonStat('Champion', detail.champion)}
    ${renderSeasonStat('Runner-up', detail.runnerUp)}
    ${renderSeasonStat('Highest PF', detail.stats.highestPoints)}
    ${renderSeasonStat('Best record', detail.stats.bestRecord)}
  `;
  seasonStandings.innerHTML = detail.teams
    .map(
      (team) => `
        <article class="standing-row ${team.finalStanding === 1 ? 'is-champion' : ''} ${team.finalStanding === 2 ? 'is-runner-up' : ''}">
          <div class="standing-row__rank">#${escapeHtml(team.finalStanding || '—')}</div>
          <div>
            <strong>${escapeHtml(team.manager || 'Unknown')}</strong>
            <span>${escapeHtml(team.team)}</span>
          </div>
          <div>${escapeHtml(formatRecord(team))}</div>
          <div>${escapeHtml(team.pointsFor)} PF</div>
          <div>${escapeHtml(team.pointsAgainst)} PA</div>
        </article>
      `
    )
    .join('');
}

function renderSeasonStat(label, team) {
  if (!team) {
    return '';
  }

  return `
    <article class="season-stat-card">
      <span>${escapeHtml(label)}</span>
      <strong>${escapeHtml(team.manager || 'Unknown')}</strong>
      <small>${escapeHtml(team.team)}</small>
    </article>
  `;
}

function renderDrafts(draftHistory) {
  if (!draftTitle || !draftSummary || !draftBoard || !draftSelector) {
    return;
  }

  const seasons = draftHistory?.seasons || [];
  if (!seasons.length) {
    draftTitle.textContent = 'Draft board';
    draftSummary.innerHTML = '<p class="empty-state">Draft history will appear after the ESPN draft cache is populated.</p>';
    draftBoard.innerHTML = '';
    draftSelector.innerHTML = '';
    return;
  }

  const selectedDraft = seasons.find((season) => String(season.year) === String(selectedDraftYear)) || seasons[0];
  selectedDraftYear = selectedDraft.year;
  const draftRounds = getDraftRounds(selectedDraft.picks || []);
  selectedDraftRound = getSelectedDraftRound(draftRounds);
  const visiblePicks = draftRounds.length
    ? selectedDraft.picks.filter((pick) => Number(pick.round) === selectedDraftRound)
    : selectedDraft.picks;
  draftTitle.textContent = `${selectedDraft.year} draft board`;

  draftSummary.innerHTML = `
    ${renderDraftStat('Draft format', selectedDraft.draftTypeLabel || 'Unknown', `${selectedDraft.pickCount} picks`)}
    ${renderDraftStat('Managers', selectedDraft.managerCount, 'Teams with picks')}
    ${renderDraftStat('Roster size', selectedDraft.rosterSize || '—', selectedDraft.rosterSummary || 'No roster settings cached')}
    ${renderDraftStat('Budget/keepers', selectedDraft.auctionBudget ? `$${selectedDraft.auctionBudget}` : '—', `${selectedDraft.keeperPickCount} keepers marked`)}
  `;

  draftBoard.innerHTML = selectedDraft.picks.length
    ? `
        ${renderDraftRoundSelector(draftRounds)}
        <div class="draft-row draft-row--heading">
          <span>Pick</span>
          <span>Player</span>
          <span>Manager</span>
          <span>Team</span>
          <span>Bid</span>
          <span>Pts</span>
        </div>
        ${visiblePicks.map(renderDraftPick).join('')}
      `
    : '<p class="empty-state">No picks were cached for this season.</p>';

  const visibleDraftSeasons = showAllDraftYears ? seasons : seasons.slice(0, 4);
  draftSelector.innerHTML = visibleDraftSeasons
    .map(
      (season) => `
        <button class="season-card ${String(season.year) === String(selectedDraftYear) ? 'is-selected' : ''}" type="button" data-draft-year="${escapeHtml(season.year)}">
          <div class="season-card__meta">${escapeHtml(getDraftFormatLabel(season))} · ${escapeHtml(season.draftTypeLabel || 'Unknown draft')}</div>
          <h3>${escapeHtml(season.year)}</h3>
          <p>${escapeHtml(season.pickCount)} picks</p>
          <div class="season-card__tag">${escapeHtml(season.rosterSize || '—')} roster spots</div>
        </button>
      `
    )
    .join('');

  if (!showAllDraftYears && seasons.length > visibleDraftSeasons.length) {
    draftSelector.insertAdjacentHTML(
      'beforeend',
      `<button class="season-card season-card--load-more" type="button" data-draft-load-more>
        <div class="season-card__meta">Older drafts</div>
        <h3>Load more</h3>
        <p>${escapeHtml(seasons.length - visibleDraftSeasons.length)} more seasons</p>
        <div class="season-card__tag">Show archive</div>
      </button>`
    );
  }
}

function getDraftRounds(picks) {
  return [...new Set(
    picks
      .map((pick) => Number(pick.round))
      .filter((round) => Number.isInteger(round) && round > 0)
  )].sort((first, second) => first - second);
}

function getSelectedDraftRound(rounds) {
  if (!rounds.length) {
    return 1;
  }

  return rounds.includes(Number(selectedDraftRound)) ? Number(selectedDraftRound) : rounds[0];
}

function renderDraftRoundSelector(rounds) {
  if (!rounds.length) {
    return '';
  }

  return `
    <div class="draft-round-selector">
      <span>Round</span>
      <div class="chart-toggle">
        ${rounds.map((round) => `
          <button class="${round === selectedDraftRound ? 'is-active' : ''}" type="button" data-draft-round="${escapeHtml(round)}">${escapeHtml(round)}</button>
        `).join('')}
      </div>
    </div>
  `;
}

function renderDraftTendencies(draftHistory) {
  if (!draftTendencies) {
    return;
  }

  const tendencies = draftHistory?.tendencies || [];
  if (!tendencies.length) {
    draftTendencies.innerHTML = '<p class="empty-state">Draft tendencies will appear after position-enriched draft data is cached.</p>';
    return;
  }

  draftTendencies.innerHTML = tendencies
    .map((profile) => {
      const topPosition = profile.topPosition
        ? `${profile.topPosition.position} (${profile.topPosition.count})`
        : '—';
      const topBid = profile.topBid
        ? `$${profile.topBid.bidAmount} ${profile.topBid.playerName} (${profile.topBid.year})`
        : '—';
      const positionMix = profile.positionCounts
        .slice(0, 4)
        .map((item) => `${item.position} ${item.count}`)
        .join(' · ');
      const starterAverages = profile.starterSpendAverages || {};

      return `
        <article class="draft-tendency-card">
          <h3>${escapeHtml(profile.manager)}</h3>
          <div><span>Drafts</span><strong>${escapeHtml(profile.draftCount || 0)}</strong></div>
          <div><span>Favorite position</span><strong>${escapeHtml(topPosition)}</strong></div>
          <div><span>Avg QB starter</span><strong>${formatMoney(starterAverages.QB)}</strong></div>
          <div><span>Avg RB starter</span><strong>${formatMoney(starterAverages.RB)}</strong></div>
          <div><span>Avg WR starter</span><strong>${formatMoney(starterAverages.WR)}</strong></div>
          <div><span>Avg TE starter</span><strong>${formatMoney(starterAverages.TE)}</strong></div>
          <div><span>Avg FLEX starter</span><strong>${formatMoney(starterAverages.FLEX)}</strong></div>
          <div><span>Avg bench</span><strong>${formatMoney(profile.averageBenchSpend)}</strong></div>
          <div><span>Top bid</span><strong>${escapeHtml(topBid)}</strong></div>
          <small>${escapeHtml(positionMix || 'No position mix cached')} · 2022-2025 drafts only</small>
        </article>
      `;
    })
    .join('');
}

function renderDraftRoi(draftHistory) {
  if (!draftRoiSummary || !draftManagerRoi || !draftSteals || !draftBusts || !draftChampionBuilds) {
    return;
  }

  const roi = draftHistory?.roi;
  renderDraftAnalyticsScope(draftHistory);
  if (!roi) {
    draftRoiSummary.innerHTML = '<p class="empty-state">Draft ROI will appear after player points data is added.</p>';
    draftManagerRoi.innerHTML = '';
    draftSteals.innerHTML = '';
    draftBusts.innerHTML = '';
    draftChampionBuilds.innerHTML = '';
    if (draftCapturedValue) draftCapturedValue.innerHTML = '';
    if (draftPostDraftAdds) draftPostDraftAdds.innerHTML = '';
    if (draftTradedAway) draftTradedAway.innerHTML = '';
    return;
  }
  const scopedRoi = getScopedDraftRoi(draftHistory);
  const scopedCapturedValue = getScopedCapturedValue(draftHistory);
  const scopedTradeImpact = getScopedTradeImpact(draftHistory);

  draftRoiSummary.innerHTML = `
    ${renderDraftStat('Matched picks', scopedRoi.summary?.matchedPicks || 0, `${scopedRoi.summary?.totalPicks || 0} eligible picks`, 'Drafted players whose ESPN ID matched the player-points file for the selected scope.')}
    ${renderDraftStat('Best manager ROI', scopedRoi.managerRoi?.[0]?.manager || '—', `${formatNumber(scopedRoi.managerRoi?.[0]?.pointsPerDollar, 2)} pts/$`, 'Drafted-player season fantasy points divided by auction dollars spent. This is production after draft day, not necessarily points kept on that roster.')}
    ${renderDraftStat('Window', formatDraftAnalyticsScope(selectedDraftAnalyticsScope), 'Half-PPR season points', 'Season buttons show one draft season. Aggregate combines 2022-2025.')}
  `;

  draftManagerRoi.innerHTML = renderDraftRoiRows(
    (scopedRoi.managerRoi || []).slice(0, 18),
    (entry) => `
      <article class="draft-roi-row">
        <div>
          <strong>${escapeHtml(entry.manager)}</strong>
          <small>${escapeHtml(entry.draftCount)} drafts · ${escapeHtml(entry.matchedPicks)} matched picks · avg finish ${formatNumber(entry.averageFinish)}</small>
        </div>
        <span>${formatNumber(entry.draftedPoints)} pts</span>
        <span>${formatNumber(entry.pointsPerDollar, 2)} pts/$</span>
      </article>
    `
  );

  draftSteals.innerHTML = renderDraftRoiRows((scopedRoi.steals || []).slice(0, 8), renderDraftValuePick);
  draftBusts.innerHTML = renderDraftRoiRows((scopedRoi.busts || []).slice(0, 8), renderDraftValuePick);
  draftChampionBuilds.innerHTML = renderDraftRoiRows(
    scopedRoi.championBuilds || [],
    (entry) => `
      <article class="draft-roi-row draft-roi-row--wide">
        <div>
          <strong>${escapeHtml(entry.year)} ${escapeHtml(entry.manager)}</strong>
          <small>${escapeHtml(entry.team || 'Champion')} · ${escapeHtml(entry.matchedPicks)} matched picks</small>
        </div>
        <span>${formatNumber(entry.draftedPoints)} pts</span>
        <span>${formatNumber(entry.pointsPerDollar, 2)} pts/$</span>
        <small>Top: ${escapeHtml(formatDraftPickLabel(entry.topPick))} · Value: ${escapeHtml(formatDraftPickLabel(entry.bestValue))}</small>
      </article>
    `
  );

  renderCapturedDraftValue(scopedCapturedValue);
  renderTradeImpact(scopedTradeImpact);
}

function renderDraftAnalyticsScope(draftHistory) {
  if (!draftAnalyticsScope) {
    return;
  }

  const seasons = Object.keys(draftHistory?.roi?.bySeason || {})
    .sort((first, second) => Number(second) - Number(first));
  const buttons = [...seasons, 'aggregate'];
  draftAnalyticsScope.innerHTML = buttons
    .map((scope) => `
      <button class="${String(scope) === String(selectedDraftAnalyticsScope) ? 'is-active' : ''}" type="button" data-draft-scope="${escapeHtml(scope)}">
        ${escapeHtml(formatDraftAnalyticsScope(scope))}
      </button>
    `)
    .join('');
}

function getScopedDraftRoi(draftHistory) {
  const roi = draftHistory?.roi || {};
  if (selectedDraftAnalyticsScope === 'aggregate') {
    return roi;
  }

  return roi.bySeason?.[String(selectedDraftAnalyticsScope)] || roi;
}

function getScopedCapturedValue(draftHistory) {
  const capturedValue = draftHistory?.capturedValue || {};
  if (selectedDraftAnalyticsScope === 'aggregate') {
    return capturedValue;
  }

  return capturedValue.bySeason?.[String(selectedDraftAnalyticsScope)] || capturedValue;
}

function getScopedTradeImpact(draftHistory) {
  const tradeImpact = draftHistory?.tradeImpact || {};
  if (selectedDraftAnalyticsScope === 'aggregate') {
    return tradeImpact;
  }

  return tradeImpact.bySeason?.[String(selectedDraftAnalyticsScope)] || tradeImpact;
}

function formatDraftAnalyticsScope(scope) {
  return scope === 'aggregate' ? 'Aggregate' : String(scope);
}

function renderCapturedDraftValue(capturedValue) {
  if (!draftCapturedValue || !draftTradedFor || !draftPostDraftAdds || !draftTradedAway) {
    return;
  }

  if (!capturedValue?.summary?.lineupSeasons) {
    draftCapturedValue.innerHTML = '<p class="empty-state">Weekly lineup cache is needed for true captured value.</p>';
    draftTradedFor.innerHTML = '<p class="empty-state">No weekly lineup data cached yet.</p>';
    draftPostDraftAdds.innerHTML = '<p class="empty-state">No weekly lineup data cached yet.</p>';
    draftTradedAway.innerHTML = '<p class="empty-state">No weekly lineup data cached yet.</p>';
    return;
  }

  draftCapturedValue.innerHTML = renderDraftRoiRows(
    (capturedValue.managerCaptured || []).slice(0, 12),
    (entry) => `
      <article class="draft-roi-row">
        <div>
          <strong>${escapeHtml(entry.manager)}</strong>
          <small>
            Drafted starter share ${renderInfoTooltip('Share of this manager’s starter points that came from players they drafted.')}
            ${formatPercent(entry.capturedShare)} · avg finish ${formatNumber(entry.averageFinish)}
          </small>
        </div>
        <span>${formatNumber(entry.draftedStarterPoints)} from drafted starters ${renderInfoTooltip("Starting lineup points from players this manager drafted and still used.")}</span>
        <span>${formatNumber(entry.tradedForStarterPoints)} from trades ${renderInfoTooltip('Starting lineup points from players this manager acquired by trade after the trade date.')}</span>
        <span>${formatNumber(entry.waiverStarterPoints)} from waivers/FA ${renderInfoTooltip('Starting lineup points from players this manager did not draft and did not acquire through a listed trade.')}</span>
        <span>${formatNumber(entry.tradedAwayPoints)} drafted points elsewhere ${renderInfoTooltip("Points from players this manager drafted that later scored on another manager's roster.")}</span>
      </article>
    `
  );

  draftTradedFor.innerHTML = renderDraftRoiRows(
    (capturedValue.tradedForPlayers || []).slice(0, 8),
    (entry) => renderCapturedPlayerRow(entry, 'traded to')
  );

  draftPostDraftAdds.innerHTML = renderDraftRoiRows(
    (capturedValue.postDraftAdds || []).slice(0, 8),
    renderCapturedPlayerRow
  );

  draftTradedAway.innerHTML = renderDraftRoiRows(
    (capturedValue.tradedAway || []).slice(0, 8),
    (entry) => renderCapturedPlayerRow(entry, 'scored for')
  );
}

function renderTradeImpact(tradeImpact) {
  if (!tradeImpactSummary || !tradeManagerLedger || !tradeBest || !tradeWorst) {
    return;
  }

  if (!tradeImpact?.summary) {
    tradeImpactSummary.innerHTML = '<p class="empty-state">Trade impact will appear after trade data is added.</p>';
    tradeManagerLedger.innerHTML = '';
    tradeBest.innerHTML = '';
    tradeWorst.innerHTML = '';
    return;
  }

  tradeImpactSummary.innerHTML = `
    ${renderDraftStat('Trades', tradeImpact.summary.tradeCount || 0, formatDraftAnalyticsScope(selectedDraftAnalyticsScope), 'Trades in the selected scope.')}
    ${renderDraftStat('Resolved players', tradeImpact.summary.resolvedPlayers || 0, `${tradeImpact.summary.totalPlayers || 0} player entries`, 'Trade player names mapped to ESPN player IDs for scoring lookups.')}
    ${renderDraftStat('Best net trade', tradeImpact.bestTrades?.[0]?.bestManager?.manager || '—', `${formatNumber(tradeImpact.bestTrades?.[0]?.bestManager?.netStarterPoints)} starter pts`, 'Best rest-of-season starter point swing from a single trade.')}
  `;

  tradeManagerLedger.innerHTML = renderDraftRoiRows(
    (tradeImpact.managerLedger || []).slice(0, 18),
    (entry) => `
      <article class="draft-roi-row">
        <div>
          <strong>${escapeHtml(entry.manager)}</strong>
          <small>${escapeHtml(entry.tradeCount)} trades · favorite partner ${escapeHtml(entry.favoritePartner || '—')}</small>
        </div>
        <span>${formatNumber(entry.receivedStarterPoints)} starter pts received</span>
        <span>${formatNumber(entry.sentStarterPoints)} starter pts sent</span>
        <span>${formatSignedNumber(entry.netStarterPoints)} net</span>
      </article>
    `
  );

  tradeBest.innerHTML = renderDraftRoiRows((tradeImpact.bestTrades || []).slice(0, 8), (trade) => renderTradeImpactRow(trade, 'bestManager'));
  tradeWorst.innerHTML = renderDraftRoiRows((tradeImpact.worstTrades || []).slice(0, 8), (trade) => renderTradeImpactRow(trade, 'worstManager'));
}

function renderTradeImpactRow(trade, resultKey) {
  const result = trade[resultKey] || {};
  const playerText = (trade.players || [])
    .map((player) => `${player.toManager} got ${player.playerName}`)
    .join(' · ');
  return `
    <article class="draft-roi-row draft-roi-row--wide">
      <div>
        <strong>${escapeHtml(trade.date || trade.year)}</strong>
        <small>${escapeHtml((trade.managers || []).join(' / '))}</small>
      </div>
      <span>${escapeHtml(result.manager || '—')}</span>
      <span>${formatSignedNumber(result.netStarterPoints)} starter pts</span>
      <small>${escapeHtml(playerText)}</small>
    </article>
  `;
}

function renderCapturedPlayerRow(entry, suffix = 'captured by') {
  const managers = suffix === 'scored for'
    ? entry.scoredFor?.join(' / ')
    : entry.manager;
  return `
    <article class="draft-roi-row">
      <div>
        <strong>${escapeHtml(entry.playerName || 'Unknown player')}</strong>
        <small>${escapeHtml(entry.year)} · ${escapeHtml(entry.position || 'Unknown')} · ${escapeHtml(suffix)} ${escapeHtml(managers || 'Unknown')}</small>
      </div>
      <span>${formatNumber(entry.starterPoints)} starter pts</span>
      <span>${formatNumber(entry.points)} roster pts</span>
    </article>
  `;
}

function renderDraftRoiRows(rows, renderer) {
  return rows.length ? rows.map(renderer).join('') : '<p class="empty-state">No matching draft value data.</p>';
}

function renderDraftValuePick(pick) {
  const managers = pick.profileManagers?.length ? pick.profileManagers.join(' / ') : pick.manager || 'Unknown';
  return `
    <article class="draft-roi-row">
      <div>
        <strong>${escapeHtml(pick.playerName || 'Unknown player')}</strong>
        <small>${escapeHtml(pick.year)} · ${escapeHtml(pick.position || 'Unknown')} · ${escapeHtml(managers)}</small>
      </div>
      <span>${formatMoney(pick.bidAmount)}</span>
      <span>${formatNumber(pick.fantasyPoints)} pts</span>
      <span>${formatNumber(pick.pointsPerDollar, 2)} pts/$</span>
    </article>
  `;
}

function formatDraftPickLabel(pick) {
  if (!pick) {
    return '—';
  }

  return `${pick.playerName || 'Unknown'} ${formatMoney(pick.bidAmount)}, ${formatNumber(pick.fantasyPoints)} pts`;
}

function formatMoney(value) {
  return value === null || value === undefined ? '—' : `$${escapeHtml(value)}`;
}

function formatNumber(value, digits = 1) {
  return value === null || value === undefined ? '—' : Number(value).toFixed(digits);
}

function formatSignedNumber(value, digits = 1) {
  if (value === null || value === undefined) {
    return '—';
  }
  const number = Number(value);
  return `${number > 0 ? '+' : ''}${number.toFixed(digits)}`;
}

function formatPercent(value) {
  return value === null || value === undefined ? '—' : `${Math.round(Number(value) * 100)}%`;
}

function getDraftFormatLabel(season) {
  const superflexSlot = (season.rosterSlots || []).find((slot) => slot.slot === 'OP');
  return superflexSlot && Number(superflexSlot.count || 0) > 0 ? 'Superflex' : 'Standard';
}

function renderDraftStat(label, value, note) {
  const tooltip = arguments.length > 3 ? arguments[3] : '';
  return `
    <article class="season-stat-card">
      <span>${escapeHtml(label)}${renderInfoTooltip(tooltip)}</span>
      <strong>${escapeHtml(value)}</strong>
      <small>${escapeHtml(note)}</small>
    </article>
  `;
}

function renderInfoTooltip(text) {
  if (!text) {
    return '';
  }

  return `<button class="info-tooltip" type="button" data-tooltip="${escapeHtml(text)}" aria-label="${escapeHtml(text)}">?</button>`;
}

function renderDraftPick(pick) {
  const pickLabel = pick.round && pick.roundPick
    ? `R${pick.round}.${pick.roundPick}`
    : `#${pick.overallPick}`;
  const bid = pick.bidAmount !== null && pick.bidAmount !== undefined && Number(pick.bidAmount) > 0
    ? `$${pick.bidAmount}`
    : '—';

  return `
    <article class="draft-row">
      <strong>${escapeHtml(pickLabel)}</strong>
      <div>
        <span>${escapeHtml(pick.playerName || 'Unknown player')}</span>
        <small>${escapeHtml(pick.position || 'Unknown')} · ${pick.keeper ? 'Keeper' : `Overall #${escapeHtml(pick.overallPick)}`}</small>
      </div>
      <span>${escapeHtml(pick.manager || 'Unknown')}</span>
      <span>${escapeHtml(pick.team || 'Unknown')}</span>
      <span>${escapeHtml(bid)}</span>
      <span>${formatNumber(pick.fantasyPoints)}</span>
    </article>
  `;
}

function getChampionTotals(seasons) {
  const totals = new Map();

  seasons.forEach((season) => {
    if (!season.champion || season.champion === 'N/A') {
      return;
    }

    totals.set(season.champion, (totals.get(season.champion) || 0) + 1);
  });

  return [...totals.entries()]
    .sort((first, second) => second[1] - first[1] || first[0].localeCompare(second[0]))
    .map(([team, titles]) => ({ team, titles }));
}

function renderChampions(champions) {
  if (!championGrid) {
    return;
  }

  championGrid.innerHTML = champions.length
    ? champions
        .map(
          (champion, index) => {
            const previous = champions[index - 1];
            const rank = previous && previous.titles === champion.titles
              ? previous.rank
              : index + 1;
            champion.rank = rank;

            return `
              <button class="champion-card champion-card--button ${champion.owner === selectedOwner ? 'is-selected' : ''}" type="button" data-owner="${escapeHtml(champion.owner || champion.team)}">
                <div class="champion-card__rank">#${rank}</div>
                <h3>${escapeHtml(champion.owner || champion.team)}</h3>
                ${champion.latestYear ? `<p>Latest year: ${escapeHtml(champion.latestYear)}</p>` : ''}
                <strong>${escapeHtml(champion.titles)} ${champion.titles === 1 ? 'title' : 'titles'}</strong>
              </button>
            `;
          }
        )
        .join('')
    : '<p class="empty-state">Champion totals will appear after the ESPN cache is populated.</p>';
}

function renderManagers(profiles) {
  if (!managerGrid) {
    return;
  }

  managerGrid.innerHTML = profiles.length
    ? profiles
        .map(
          (profile) => `
            <button class="manager-card ${profile.owner === selectedOwner ? 'is-selected' : ''}" type="button" data-owner="${escapeHtml(profile.owner)}">
              <h3>${escapeHtml(profile.owner)}</h3>
              <span>${escapeHtml(profile.seasonCount)} seasons</span>
              <strong>${escapeHtml(profile.titles)} ${profile.titles === 1 ? 'title' : 'titles'}</strong>
            </button>
          `
        )
        .join('')
    : '<p class="empty-state">Manager profiles will appear after the ESPN cache is populated.</p>';
}

function renderManagerChart(profiles, playoffVictories) {
  if (!finishChart || !managerChartTitle) {
    return;
  }

  managerChartButtons.forEach((button) => {
    button.classList.toggle('is-active', button.dataset.managerChart === managerChartMode);
  });

  if (managerChartMode === 'playoffVictories') {
    renderPlayoffVictoriesChart(playoffVictories);
    return;
  }

  renderFinishChart(profiles);
}

function renderHistoryView() {
  if (!historyPanels.length) {
    return;
  }

  historyViewButtons.forEach((button) => {
    button.classList.toggle('is-active', button.dataset.historyView === historyViewMode);
  });
  historyPanels.forEach((panel) => {
    panel.hidden = panel.dataset.historyPanel !== historyViewMode;
  });
}

function renderFinishChart(profiles) {
  managerChartTitle.textContent = 'Average finish';
  const chartProfiles = profiles
    .filter((profile) => profile.averageFinish !== null && profile.averageFinish !== undefined)
    .sort((first, second) => first.averageFinish - second.averageFinish || first.owner.localeCompare(second.owner));
  const maxFinish = Math.max(...chartProfiles.map((profile) => profile.averageFinish), 12);

  finishChart.innerHTML = chartProfiles.length
    ? chartProfiles
        .map((profile) => {
          const width = Math.max(8, (profile.averageFinish / maxFinish) * 100);

          return `
            <button class="finish-row ${profile.owner === selectedOwner ? 'is-selected' : ''}" type="button" data-owner="${escapeHtml(profile.owner)}">
              <span>${escapeHtml(profile.owner)}</span>
              <div class="finish-bar-track">
                <div class="finish-bar" style="width: ${width}%"></div>
              </div>
              <strong>${escapeHtml(profile.averageFinish)}</strong>
            </button>
          `;
        })
        .join('')
    : '<p class="empty-state">Average finish chart will appear after profiles are loaded.</p>';
}

function renderPlayoffVictoriesChart(playoffVictories) {
  managerChartTitle.textContent = 'Playoff victories';
  const entries = playoffVictories
    .filter((entry) => entry.total > 0)
    .sort((first, second) => second.total - first.total || second.playoffWins - first.playoffWins || first.owner.localeCompare(second.owner));
  const maxWins = Math.max(...entries.map((entry) => entry.total), 1);

  finishChart.innerHTML = entries.length
    ? entries
        .map((entry) => {
          const width = Math.max(8, (entry.total / maxWins) * 100);
          const detail = `${entry.playoffWins} bracket ${entry.playoffWins === 1 ? 'win' : 'wins'} + ${entry.byeWins} ${entry.byeWins === 1 ? 'bye' : 'byes'}`;

          return `
            <button class="finish-row finish-row--playoffs ${entry.owner === selectedOwner ? 'is-selected' : ''}" type="button" data-owner="${escapeHtml(entry.owner)}">
              <span>${escapeHtml(entry.owner)}</span>
              <div class="finish-bar-track" aria-label="${escapeHtml(detail)}">
                <div class="finish-bar" style="width: ${width}%"></div>
              </div>
              <strong>${escapeHtml(entry.total)}</strong>
              <small>${escapeHtml(detail)}</small>
            </button>
          `;
        })
        .join('')
    : '<p class="empty-state">Playoff victory totals will appear after matchup history is loaded.</p>';
}

function formatRecord(season) {
  const wins = season.wins ?? 0;
  const losses = season.losses ?? 0;
  const ties = season.ties ?? 0;
  return ties ? `${wins}-${losses}-${ties}` : `${wins}-${losses}`;
}

function renderOwnerProfile(profiles, ownerName) {
  if (!profileOwnerName || !profileSummary || !profileSeasons) {
    return;
  }

  const profile = profiles.find((item) => item.owner === ownerName) || profiles[0];

  if (!profile) {
    profileOwnerName.textContent = 'Owner history';
    profileSummary.innerHTML = '<p class="empty-state">Select a champion to view their full history.</p>';
    profileSeasons.innerHTML = '';
    return;
  }

  selectedOwner = profile.owner;
  profileOwnerName.textContent = `${profile.owner} history`;
  profileSummary.innerHTML = `
    <article class="profile-stat">
      <span>Titles</span>
      <strong>${escapeHtml(profile.titles)}</strong>
    </article>
    <article class="profile-stat">
      <span>Runner-up finishes</span>
      <strong>${escapeHtml(profile.runnerUpFinishes)}</strong>
    </article>
    <article class="profile-stat">
      <span>Best finish</span>
      <strong>${profile.bestFinish ? `#${escapeHtml(profile.bestFinish)}` : '—'}</strong>
    </article>
    <article class="profile-stat">
      <span>Worst finish</span>
      <strong>${profile.worstFinish ? `#${escapeHtml(profile.worstFinish)}` : '—'}</strong>
    </article>
    <article class="profile-stat">
      <span>Average finish</span>
      <strong>${profile.averageFinish ?? '—'}</strong>
    </article>
  `;
  profileSeasons.innerHTML = profile.seasons
    .map(
      (season) => `
        <article class="profile-season ${season.finalStanding === 1 ? 'is-title' : ''} ${season.finalStanding === profile.worstFinish ? 'is-worst-finish' : ''}">
          <div>
            <strong>${escapeHtml(season.year)}</strong>
            <span>${escapeHtml(season.team)}</span>
          </div>
          <div>${escapeHtml(formatRecord(season))}</div>
          <div>${escapeHtml(season.pointsFor)} PF</div>
          <div>${season.finalStanding ? `#${escapeHtml(season.finalStanding)}` : '—'}</div>
        </article>
      `
    )
    .join('');
}

function getComparisonManagers(profiles) {
  if (!compareA || !compareB) {
    const owners = profiles.map((profile) => profile.owner);
    return [selectedOwner || owners[0], owners.find((owner) => owner !== selectedOwner) || owners[1] || owners[0]];
  }

  const owners = profiles.map((profile) => profile.owner);
  const first = selectedOwner || compareA.value || owners[0];
  const second = compareB.value || owners.find((owner) => owner !== first) || owners[1] || owners[0];

  return [first, second];
}

function renderComparison(profiles) {
  if (!compareA || !compareB || !comparisonSummary || !comparisonOverlap) {
    return;
  }

  if (profiles.length < 2) {
    comparisonSummary.innerHTML = '<p class="empty-state">At least two managers are needed for comparison.</p>';
    comparisonOverlap.innerHTML = '';
    return;
  }

  const owners = profiles.map((profile) => profile.owner);
  const [firstOwner, secondOwner] = getComparisonManagers(profiles);
  compareA.innerHTML = owners.map((owner) => `<option value="${escapeHtml(owner)}">${escapeHtml(owner)}</option>`).join('');
  compareB.innerHTML = owners.map((owner) => `<option value="${escapeHtml(owner)}">${escapeHtml(owner)}</option>`).join('');
  compareA.value = firstOwner;
  compareB.value = secondOwner;

  const first = profiles.find((profile) => profile.owner === firstOwner);
  const second = profiles.find((profile) => profile.owner === secondOwner);
  if (!first || !second) {
    return;
  }

  comparisonSummary.innerHTML = `
    ${renderComparisonCard(first)}
    ${renderComparisonCard(second)}
  `;
  if (comparisonHeadToHead) {
    comparisonHeadToHead.innerHTML = renderHeadToHead(first.owner, second.owner, currentData.headToHead || []);
  }
  comparisonOverlap.innerHTML = renderOverlap(first, second);
}

function renderComparisonCard(profile) {
  return `
    <article class="comparison-card">
      <h3>${escapeHtml(profile.owner)}</h3>
      <div><span>Titles</span><strong>${escapeHtml(profile.titles)}</strong></div>
      <div><span>Runner-up</span><strong>${escapeHtml(profile.runnerUpFinishes)}</strong></div>
      <div><span>Best</span><strong>${profile.bestFinish ? `#${escapeHtml(profile.bestFinish)}` : '—'}</strong></div>
      <div><span>Worst</span><strong>${profile.worstFinish ? `#${escapeHtml(profile.worstFinish)}` : '—'}</strong></div>
      <div><span>Average</span><strong>${profile.averageFinish ?? '—'}</strong></div>
      <div><span>Seasons</span><strong>${escapeHtml(profile.seasonCount)}</strong></div>
      <div><span>Total PF</span><strong>${escapeHtml(profile.totalPointsFor)}</strong></div>
    </article>
  `;
}

function renderHeadToHead(firstOwner, secondOwner, headToHead) {
  const pair = headToHead.find((item) => item.managers.includes(firstOwner) && item.managers.includes(secondOwner));

  if (!pair) {
    return '<p class="empty-state">No head-to-head matchups are cached for these managers yet.</p>';
  }

  const firstWins = pair.wins[firstOwner] || 0;
  const secondWins = pair.wins[secondOwner] || 0;
  const recent = pair.matchups.slice(0, 6);

  return `
    <article class="head-to-head-card">
      <div>
        <span>Head-to-head</span>
        <strong>${escapeHtml(firstOwner)} ${escapeHtml(firstWins)} - ${escapeHtml(secondWins)} ${escapeHtml(secondOwner)}${pair.ties ? ` - ${escapeHtml(pair.ties)} ties` : ''}</strong>
        <small>${escapeHtml(pair.totalMatchups)} total matchups</small>
      </div>
      <div class="head-to-head-list">
        ${recent
          .map(
            (matchup) => `
              <div class="head-to-head-row">
                <span>${escapeHtml(matchup.year)} W${escapeHtml(matchup.week)}${matchup.isPlayoff ? ' · Playoff' : ''}</span>
                <strong>${escapeHtml(matchup.winner)}</strong>
                <small>${escapeHtml(matchup.away.manager)} ${escapeHtml(matchup.away.score)} @ ${escapeHtml(matchup.home.manager)} ${escapeHtml(matchup.home.score)}</small>
              </div>
            `
          )
          .join('')}
      </div>
    </article>
  `;
}

function renderOverlap(first, second) {
  const secondByYear = new Map(second.seasons.map((season) => [season.year, season]));
  const overlap = first.seasons
    .filter((season) => secondByYear.has(season.year))
    .map((firstSeason) => ({ first: firstSeason, second: secondByYear.get(firstSeason.year) }))
    .sort((left, right) => right.first.year - left.first.year);

  if (!overlap.length) {
    return '<p class="empty-state">These managers do not have overlapping seasons.</p>';
  }

  return `
    <div class="comparison-overlap__heading">
      <span>Year</span>
      <span>${escapeHtml(first.owner)}</span>
      <span>${escapeHtml(second.owner)}</span>
      <span>Edge</span>
    </div>
    ${overlap
      .map(({ first: firstSeason, second: secondSeason }) => {
        const edge = getSeasonEdge(first.owner, firstSeason, second.owner, secondSeason);

        return `
          <article class="comparison-row">
            <strong>${escapeHtml(firstSeason.year)}</strong>
            <div>
              <span>#${escapeHtml(firstSeason.finalStanding || '—')} · ${escapeHtml(formatRecord(firstSeason))}</span>
              <small>${escapeHtml(firstSeason.pointsFor)} PF</small>
            </div>
            <div>
              <span>#${escapeHtml(secondSeason.finalStanding || '—')} · ${escapeHtml(formatRecord(secondSeason))}</span>
              <small>${escapeHtml(secondSeason.pointsFor)} PF</small>
            </div>
            <strong>${escapeHtml(edge)}</strong>
          </article>
        `;
      })
      .join('')}
  `;
}

function getSeasonEdge(firstOwner, firstSeason, secondOwner, secondSeason) {
  if (firstSeason.finalStanding && secondSeason.finalStanding && firstSeason.finalStanding !== secondSeason.finalStanding) {
    return firstSeason.finalStanding < secondSeason.finalStanding ? firstOwner : secondOwner;
  }

  if (firstSeason.pointsFor !== secondSeason.pointsFor) {
    return firstSeason.pointsFor > secondSeason.pointsFor ? firstOwner : secondOwner;
  }

  return 'Tie';
}

refreshButton?.addEventListener('click', () => {
  refreshHistoryCache().then(loadData).catch((error) => {
    console.error('Unable to load league history data', error);
  });
});

seasonGrid?.addEventListener('click', (event) => {
  const seasonButton = event.target.closest('[data-year]');
  if (!seasonButton || !currentData) {
    return;
  }

  selectedYear = Number(seasonButton.dataset.year);
  renderSeasonDetail(currentData.seasonDetails || [], selectedYear);

  const seasonDetail = document.querySelector('#season-detail');
  if (seasonDetail) {
    seasonDetail.scrollIntoView({ behavior: 'smooth', block: 'start' });
    return;
  }

  window.location.href = `seasons.html?year=${encodeURIComponent(selectedYear)}`;
});

championGrid?.addEventListener('click', (event) => {
  const championCard = event.target.closest('[data-owner]');
  if (!championCard || !currentData) {
    return;
  }

  selectOwner(championCard.dataset.owner);
});

document.querySelector('#managers')?.addEventListener('click', (event) => {
  const chartButton = event.target.closest('[data-manager-chart]');
  if (chartButton && currentData) {
    managerChartMode = chartButton.dataset.managerChart;
    renderManagerChart(currentData.ownerProfiles || [], currentData.playoffVictories || []);
    return;
  }

  const managerCard = event.target.closest('[data-owner]');
  if (!managerCard || !currentData) {
    return;
  }

  selectOwner(managerCard.dataset.owner);
});

document.addEventListener('click', (event) => {
  const viewButton = event.target.closest('[data-history-view]');
  if (!viewButton) {
    return;
  }

  historyViewMode = viewButton.dataset.historyView;
  renderHistoryView();
});

championshipList?.addEventListener('click', (event) => {
  const ownerButton = event.target.closest('[data-owner]');
  if (!ownerButton || !currentData || !ownerButton.dataset.owner) {
    return;
  }

  selectOwner(ownerButton.dataset.owner);
});

sackoList?.addEventListener('click', (event) => {
  const ownerButton = event.target.closest('[data-owner]');
  if (!ownerButton || !currentData || !ownerButton.dataset.owner) {
    return;
  }

  selectOwner(ownerButton.dataset.owner);
});

draftSelector?.addEventListener('click', (event) => {
  const loadMoreButton = event.target.closest('[data-draft-load-more]');
  if (loadMoreButton && currentData) {
    showAllDraftYears = true;
    renderDrafts(currentData.draftHistory);
    return;
  }

  const draftButton = event.target.closest('[data-draft-year]');
  if (!draftButton || !currentData) {
    return;
  }

  selectedDraftYear = Number(draftButton.dataset.draftYear);
  renderDrafts(currentData.draftHistory);
  document.querySelector('#drafts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

draftBoard?.addEventListener('click', (event) => {
  const roundButton = event.target.closest('[data-draft-round]');
  if (!roundButton || !currentData) {
    return;
  }

  selectedDraftRound = Number(roundButton.dataset.draftRound);
  renderDrafts(currentData.draftHistory);
});

draftAnalyticsScope?.addEventListener('click', (event) => {
  const scopeButton = event.target.closest('[data-draft-scope]');
  if (!scopeButton || !currentData) {
    return;
  }

  selectedDraftAnalyticsScope = scopeButton.dataset.draftScope;
  renderDraftRoi(currentData.draftHistory);
});

compareA?.addEventListener('change', () => {
  if (currentData) {
    selectedOwner = compareA.value;
    renderOwnerProfile(currentData.ownerProfiles || [], selectedOwner);
    renderManagers(currentData.ownerProfiles || []);
    renderManagerChart(currentData.ownerProfiles || [], currentData.playoffVictories || []);
    renderComparison(currentData.ownerProfiles || []);
  }
});

compareB?.addEventListener('change', () => {
  if (currentData) {
    renderComparison(currentData.ownerProfiles || []);
  }
});

ensureNavLinks();

loadData().catch((error) => {
  console.error('Unable to load league history data', error);
  const fallbackNode = seasonGrid || recordGrid || championGrid || managerGrid || document.querySelector('main');
  if (fallbackNode) {
    fallbackNode.innerHTML = '<p>Data could not be loaded.</p>';
  }
});
