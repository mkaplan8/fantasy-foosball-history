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
const profileDraftIdentity = document.querySelector('#profile-draft-identity');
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
const draftCapturedValue = document.querySelector('#draft-captured-value');
const tradeImpactSummary = document.querySelector('#trade-impact-summary');
const tradeManagerLedger = document.querySelector('#trade-manager-ledger');
const tradeImpactful = document.querySelector('#trade-impactful');
const positionSummary = document.querySelector('#position-summary');
const positionPriceCurves = document.querySelector('#position-price-curves');
const positionHitRates = document.querySelector('#position-hit-rates');
const positionScarcity = document.querySelector('#position-scarcity');
const auctionTierSummary = document.querySelector('#auction-tier-summary');
const auctionTierTradeoffs = document.querySelector('#auction-tier-tradeoffs');
const auctionReplacementLevels = document.querySelector('#auction-replacement-levels');
const auctionVorTiers = document.querySelector('#auction-vor-tiers');
const auctionTakeaways = document.querySelector('#auction-takeaways');
const auctionStrategies = document.querySelector('#auction-strategies');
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
  ensureNavLink(nav, 'position-lab.html', 'Position Lab', 'records.html');
  ensureNavLink(nav, 'auction-tiers.html', 'Auction Tiers', 'records.html');
  ensureNavLink(nav, 'odds.html', 'Odds', 'records.html');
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
  renderPositionLab(data.draftHistory);
  renderAuctionTiers(data.draftHistory);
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
  if (!draftRoiSummary || !draftManagerRoi) {
    return;
  }

  const roi = draftHistory?.roi;
  renderDraftAnalyticsScope(draftHistory);
  if (!roi) {
    draftRoiSummary.innerHTML = '<p class="empty-state">Draft ROI will appear after player points data is added.</p>';
    draftManagerRoi.innerHTML = '';
    if (draftCapturedValue) draftCapturedValue.innerHTML = '';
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
  if (!draftCapturedValue) {
    return;
  }

  if (!capturedValue?.summary?.lineupSeasons) {
    draftCapturedValue.innerHTML = '<p class="empty-state">Weekly lineup cache is needed for true captured value.</p>';
    return;
  }

  draftCapturedValue.innerHTML = renderDraftRoiRows(
    (capturedValue.managerCaptured || []).slice(0, 12),
    (entry) => `
      <article class="draft-roi-row draft-roi-row--lineup-source">
        <div>
          <strong>${escapeHtml(entry.manager)}</strong>
          <small>
            Drafted starter share ${renderInfoTooltip('Share of this manager’s starter points that came from players they drafted.')}
            ${formatPercent(entry.capturedShare)} · avg finish ${formatNumber(entry.averageFinish)}
          </small>
        </div>
        <span><strong>${formatNumber(entry.draftedStarterPoints)}</strong><small>drafted starters ${renderInfoTooltip("Starting lineup points from players this manager drafted and still used.")}</small></span>
        <span><strong>${formatNumber(entry.tradedForStarterPoints)}</strong><small>from trades ${renderInfoTooltip('Starting lineup points from players this manager acquired by trade after the trade date.')}</small></span>
        <span><strong>${formatNumber(entry.waiverStarterPoints)}</strong><small>waivers/FA ${renderInfoTooltip('Starting lineup points from players this manager did not draft and did not acquire through a listed trade.')}</small></span>
        <span class="draft-roi-row__bad-value"><strong>${formatNumber(entry.tradedAwayPoints)}</strong><small>traded away/dropped ${renderInfoTooltip("Points from players this manager drafted that later scored on another manager's roster.")}</small></span>
      </article>
    `
  );

}

function renderTradeImpact(tradeImpact) {
  if (!tradeImpactSummary || !tradeManagerLedger || !tradeImpactful) {
    return;
  }

  if (!tradeImpact?.summary) {
    tradeImpactSummary.innerHTML = '<p class="empty-state">Trade impact will appear after trade data is added.</p>';
    tradeManagerLedger.innerHTML = '';
    tradeImpactful.innerHTML = '';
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
      <article class="draft-roi-row draft-roi-row--trade-ledger">
        <div>
          <strong>${escapeHtml(entry.manager)}</strong>
          <small>${escapeHtml(entry.tradeCount)} trades · favorite partner ${escapeHtml(entry.favoritePartner || '—')}</small>
        </div>
        <span><strong>${formatNumber(entry.receivedStarterPoints)}</strong><small>starter pts received</small></span>
        <span class="draft-roi-row__bad-value"><strong>-${formatNumber(entry.sentStarterPoints)}</strong><small>starter pts sent</small></span>
        <span class="${Number(entry.netStarterPoints) < 0 ? 'draft-roi-row__bad-value' : ''}"><strong>${formatSignedNumber(entry.netStarterPoints)}</strong><small>net</small></span>
      </article>
    `
  );

  tradeImpactful.innerHTML = renderDraftRoiRows((tradeImpact.bestTrades || []).slice(0, 10), renderTradeImpactRow);
}

function renderTradeImpactRow(trade) {
  const winner = trade.bestManager || {};
  const loser = trade.worstManager || {};
  const netEffect = Math.abs(Number(winner.netStarterPoints || 0));
  const playerText = (trade.players || [])
    .map((player) => `${player.toManager} got ${player.playerName}`)
    .join(' · ');
  return `
    <article class="draft-roi-row draft-roi-row--impactful-trade">
      <div>
        <strong>${escapeHtml(trade.date || trade.year)}</strong>
        <small>${escapeHtml((trade.managers || []).join(' / '))}</small>
      </div>
      <span><strong>${escapeHtml(winner.manager || '—')}</strong><small>winner</small></span>
      <span class="draft-roi-row__bad-value"><strong>${escapeHtml(loser.manager || '—')}</strong><small>loser</small></span>
      <span><strong>${formatNumber(netEffect)}</strong><small>net effect</small></span>
      <small>${escapeHtml(playerText)}</small>
    </article>
  `;
}

const POSITION_LAB_POSITIONS = ['QB', 'RB', 'WR', 'TE'];
const POSITION_FINISH_TIERS = {
  QB: [
    { label: 'QB1-3', min: 1, max: 3 },
    { label: 'QB4-8', min: 4, max: 8 },
    { label: 'QB9-12', min: 9, max: 12 },
    { label: 'QB13-24', min: 13, max: 24 },
  ],
  RB: [
    { label: 'RB1-6', min: 1, max: 6 },
    { label: 'RB7-12', min: 7, max: 12 },
    { label: 'RB13-24', min: 13, max: 24 },
    { label: 'RB25-36', min: 25, max: 36 },
  ],
  WR: [
    { label: 'WR1-6', min: 1, max: 6 },
    { label: 'WR7-12', min: 7, max: 12 },
    { label: 'WR13-24', min: 13, max: 24 },
    { label: 'WR25-36', min: 25, max: 36 },
  ],
  TE: [
    { label: 'TE1-3', min: 1, max: 3 },
    { label: 'TE4-8', min: 4, max: 8 },
    { label: 'TE9-12', min: 9, max: 12 },
    { label: 'TE13-24', min: 13, max: 24 },
  ],
};
const POSITION_STARTER_HIT_TARGETS = { QB: 24, RB: 24, WR: 36, TE: 12 };
const POSITION_IMPACT_HIT_TARGETS = { QB: 12, RB: 12, WR: 18, TE: 6 };
const POSITION_SCARCITY_RANKS = {
  QB: [1, 3, 8, 12, 24],
  RB: [1, 6, 12, 24, 36],
  WR: [1, 6, 12, 24, 36],
  TE: [1, 3, 8, 12, 24],
};
const POSITION_SPEND_TIERS = [
  { label: '$50+', min: 50, max: Infinity },
  { label: '$40-49', min: 40, max: 49 },
  { label: '$30-39', min: 30, max: 39 },
  { label: '$20-29', min: 20, max: 29 },
  { label: '$10-19', min: 10, max: 19 },
  { label: '$1-9', min: 1, max: 9 },
  { label: '$0', min: 0, max: 0 },
];
const AUCTION_BUDGET = 200;
const AUCTION_COST_TIERS = [
  { label: '$60+', min: 60, max: Infinity },
  { label: '$40-59', min: 40, max: 59 },
  { label: '$20-39', min: 20, max: 39 },
  { label: '$10-19', min: 10, max: 19 },
  { label: '$1-9', min: 1, max: 9 },
  { label: '$0', min: 0, max: 0 },
];
const AUCTION_BASELINE_MIN_SAMPLE = 4;
const AUCTION_THIN_SAMPLE_MAX = 2;

function renderPositionLab(draftHistory) {
  if (!positionSummary || !positionPriceCurves || !positionHitRates || !positionScarcity) {
    return;
  }

  const picks = getPositionLabPicks(draftHistory);
  if (!picks.length) {
    positionSummary.innerHTML = '<p class="empty-state">Position analytics need 2022-2025 draft picks with positions and fantasy points.</p>';
    positionPriceCurves.innerHTML = '';
    positionHitRates.innerHTML = '';
    positionScarcity.innerHTML = '';
    return;
  }

  const priceEligible = picks.filter((pick) => pick.priceEligible);
  const seasons = [...new Set(picks.map((pick) => pick.year))].sort();
  const priceCurves = buildPositionPriceCurves(priceEligible);
  const hitRates = buildPositionHitRates(priceEligible);
  const scarcity = buildPositionScarcity(picks);
  const biggestDrop = getBiggestScarcityDrop(scarcity);
  const bestMarket = getBestMarketTier(priceCurves);

  positionSummary.innerHTML = `
    ${renderDraftStat('Window', `${seasons[0]}-${seasons[seasons.length - 1]}`, `${seasons.length} seasons`, 'Static analysis from cached draft and player scoring data.')}
    ${renderDraftStat('Auction sample', priceEligible.length, `${picks.length} scored position picks`, 'Price calculations exclude keepers and non-QB/RB/WR/TE picks.')}
    ${renderDraftStat('Best top-tier price', bestMarket?.position || '—', bestMarket ? `${formatDollars(bestMarket.averageBid)} avg for ${bestMarket.label}` : '—', 'Lowest average auction price among top positional finish tiers.')}
    ${renderDraftStat('Largest drop-off', biggestDrop?.position || '—', biggestDrop ? `${formatNumber(biggestDrop.drop)} pts to ${biggestDrop.label}` : '—', 'Average point gap from positional rank 1 to a key starter-depth rank.')}
  `;

  positionPriceCurves.innerHTML = POSITION_LAB_POSITIONS
    .map((position) => renderPositionPriceCard(position, priceCurves[position] || []))
    .join('');

  positionHitRates.innerHTML = POSITION_LAB_POSITIONS
    .map((position) => renderPositionHitRateCard(position, hitRates[position] || []))
    .join('');

  positionScarcity.innerHTML = POSITION_LAB_POSITIONS
    .map((position) => renderPositionScarcityCard(position, scarcity[position] || []))
    .join('');
}

function renderAuctionTiers(draftHistory) {
  if (!auctionTierSummary || !auctionTierTradeoffs) {
    return;
  }

  const picks = getPositionLabPicks(draftHistory).filter((pick) => pick.priceEligible);
  if (!picks.length) {
    auctionTierSummary.innerHTML = '<p class="empty-state">Auction tier economics need 2022-2025 auction picks with prices and fantasy points.</p>';
    auctionTierTradeoffs.innerHTML = '';
    if (auctionReplacementLevels) auctionReplacementLevels.innerHTML = '';
    if (auctionVorTiers) auctionVorTiers.innerHTML = '';
    if (auctionTakeaways) auctionTakeaways.innerHTML = '';
    if (auctionStrategies) auctionStrategies.innerHTML = '';
    return;
  }

  const tiersByPosition = buildAuctionTierEconomics(picks);
  const replacementLevels = buildAuctionReplacementLevels(picks);
  const vorTiers = buildAuctionVorTiers(picks);
  const allRows = POSITION_LAB_POSITIONS.flatMap((position) => tiersByPosition[position] || []);
  const discountZones = getAuctionDiscountZones(allRows);
  const dangerZones = getAuctionDangerZones(allRows);
  const takeaways = buildAuctionTakeaways(discountZones, dangerZones, vorTiers);
  const strategies = buildAuctionStrategies(tiersByPosition, vorTiers, discountZones, dangerZones);
  const bestDiscount = discountZones[0];
  const bestVor = getBestVorTier(vorTiers);

  auctionTierSummary.innerHTML = `
    ${renderDraftStat('Budget', formatDollars(AUCTION_BUDGET), 'League auction cap', 'Every cost tier is shown as a share of a $200 budget.')}
    ${renderDraftStat('Sample', picks.length, 'QB/RB/WR/TE picks', '2022-2025 non-keeper auction picks with cached fantasy points.')}
    ${renderDraftStat('Best VOR tier', bestVor ? `${bestVor.position} ${bestVor.label}` : '—', bestVor ? `${formatSignedNumber(bestVor.averageVor)} avg VOR` : '—', 'Best average edge over that position’s replacement line.')}
    ${renderDraftStat('Best tier down', bestDiscount ? `${bestDiscount.position} ${bestDiscount.label}` : '—', bestDiscount ? `${formatDollars(Math.abs(bestDiscount.costDelta))} cheaper · ${formatSignedNumber(bestDiscount.pointDelta)} pts` : '—', 'Largest money saved with the smallest point penalty versus the sample-safe baseline tier.')}
  `;

  auctionTierTradeoffs.innerHTML = POSITION_LAB_POSITIONS
    .map((position) => renderAuctionTierCard(position, tiersByPosition[position] || []))
    .join('');

  if (auctionVorTiers) {
    auctionVorTiers.innerHTML = POSITION_LAB_POSITIONS
      .map((position) => renderAuctionVorTierCard(position, vorTiers[position] || []))
      .join('');
  }

  if (auctionTakeaways) {
    auctionTakeaways.innerHTML = renderAuctionTakeaways(takeaways);
  }

  if (auctionStrategies) {
    auctionStrategies.innerHTML = renderAuctionStrategies(strategies);
  }

  if (auctionReplacementLevels) {
    auctionReplacementLevels.innerHTML = POSITION_LAB_POSITIONS
      .map((position) => renderAuctionReplacementCard(position, replacementLevels[position] || []))
      .join('');
  }
}

function buildAuctionTierEconomics(picks) {
  return Object.fromEntries(POSITION_LAB_POSITIONS.map((position) => {
    const starterRank = POSITION_STARTER_HIT_TARGETS[position];
    const impactRank = POSITION_IMPACT_HIT_TARGETS[position];
    const positionPicks = picks.filter((pick) => pick.position === position);
    const rows = AUCTION_COST_TIERS.map((tier) => {
      const tierPicks = positionPicks.filter((pick) => pick.bidAmount >= tier.min && pick.bidAmount <= tier.max);
      const averageBid = average(tierPicks.map((pick) => pick.bidAmount));
      const averagePoints = average(tierPicks.map((pick) => pick.fantasyPoints));
      const starterHits = tierPicks.filter((pick) => pick.positionRank <= starterRank);
      const impactHits = tierPicks.filter((pick) => pick.positionRank <= impactRank);
      return {
        position,
        label: tier.label,
        count: tierPicks.length,
        averageBid,
        budgetShare: averageBid === null ? null : averageBid / AUCTION_BUDGET,
        averagePoints,
        averageFinish: average(tierPicks.map((pick) => pick.positionRank)),
        starterHitRate: tierPicks.length ? starterHits.length / tierPicks.length : null,
        impactHitRate: tierPicks.length ? impactHits.length / tierPicks.length : null,
      };
    }).filter((row) => row.count);

    const baseline = getAuctionBaselineRow(rows);
    rows.forEach((row) => {
      row.isBaseline = row === baseline;
      row.isThinSample = row.count <= AUCTION_THIN_SAMPLE_MAX;
      row.baselineLabel = baseline?.label || '—';
      row.costDelta = baseline && row.averageBid !== null ? row.averageBid - baseline.averageBid : null;
      row.pointDelta = baseline && row.averagePoints !== null ? row.averagePoints - baseline.averagePoints : null;
      row.pointDeltaPerDollarDelta = row.costDelta !== null && row.pointDelta !== null && Math.abs(row.costDelta) > 0
        ? row.pointDelta / Math.abs(row.costDelta)
        : null;
    });

    return [position, rows];
  }));
}

function renderAuctionTierCard(position, rows) {
  return `
    <article class="position-card auction-tier-card">
      <div class="position-card__heading">
        <h3>${escapeHtml(position)} tiers</h3>
        <small>Baseline = ${escapeHtml(rows.find((row) => row.isBaseline)?.label || 'sample-safe tier')} · Impact = ${escapeHtml(position)}${escapeHtml(POSITION_IMPACT_HIT_TARGETS[position])} or better</small>
      </div>
      <div class="auction-tier-table">
        <div class="auction-tier-table__row auction-tier-table__row--heading">
          <span>Tier</span>
          <span>Avg $</span>
          <span>Budget</span>
          <span>Avg pts</span>
          <span>Cost vs Base</span>
          <span>Pts vs Base</span>
          <span>Pts/$ vs Base</span>
          <span>Impact</span>
        </div>
        ${rows.map((row) => `
          <div class="auction-tier-table__row ${row.isThinSample ? 'auction-tier-table__row--thin' : ''} ${row.isBaseline ? 'auction-tier-table__row--baseline' : ''}">
            <span>${escapeHtml(row.label)} <small>${escapeHtml(row.count)} picks${row.isThinSample ? ' · thin sample' : ''}${row.isBaseline ? ' · baseline' : ''}</small></span>
            <strong>${formatDollars(row.averageBid)}</strong>
            <span>${formatPercent(row.budgetShare)}</span>
            <span>${formatNumber(row.averagePoints)}</span>
            <span>${formatSignedDollars(row.costDelta)}</span>
            <span>${formatSignedNumber(row.pointDelta)}</span>
            <span>${formatSignedNumber(row.pointDeltaPerDollarDelta, 2)}</span>
            <span>${formatPercent(row.impactHitRate)}</span>
          </div>
        `).join('')}
      </div>
    </article>
  `;
}

function buildAuctionReplacementLevels(picks) {
  return Object.fromEntries(POSITION_LAB_POSITIONS.map((position) => {
    const ranks = POSITION_SCARCITY_RANKS[position];
    const replacementRank = POSITION_STARTER_HIT_TARGETS[position];
    const positionPicks = picks.filter((pick) => pick.position === position);
    const byYear = groupBy(positionPicks, (pick) => pick.year);
    const rows = [...new Set([...ranks, replacementRank])]
      .sort((first, second) => first - second)
      .map((rank) => {
        const rankPicks = Object.values(byYear)
          .map((yearPicks) => yearPicks.find((pick) => pick.positionRank === rank))
          .filter(Boolean);
        return {
          label: `${position}${rank}`,
          rank,
          count: rankPicks.length,
          averageBid: average(rankPicks.map((pick) => pick.bidAmount)),
          averagePoints: average(rankPicks.map((pick) => pick.fantasyPoints)),
        };
      });
    const topAverage = rows[0]?.averagePoints || 0;
    rows.forEach((row) => {
      row.dropFromTop = row.averagePoints === null ? null : topAverage - row.averagePoints;
      row.isReplacement = row.rank === replacementRank;
    });
    return [position, rows];
  }));
}

function buildAuctionVorTiers(picks) {
  const replacementPoints = getReplacementPointsByYearPosition(picks);
  return Object.fromEntries(POSITION_LAB_POSITIONS.map((position) => {
    const positionPicks = picks
      .filter((pick) => pick.position === position)
      .map((pick) => ({
        ...pick,
        replacementPoints: replacementPoints[`${pick.year}-${position}`] ?? null,
      }))
      .map((pick) => ({
        ...pick,
        valueOverReplacement: pick.replacementPoints === null ? null : pick.fantasyPoints - pick.replacementPoints,
      }))
      .filter((pick) => pick.valueOverReplacement !== null);

    const rows = POSITION_FINISH_TIERS[position].map((tier) => {
      const tierPicks = positionPicks.filter((pick) => pick.positionRank >= tier.min && pick.positionRank <= tier.max);
      const averageBid = average(tierPicks.map((pick) => pick.bidAmount));
      const averageVor = average(tierPicks.map((pick) => pick.valueOverReplacement));
      return {
        label: tier.label,
        count: tierPicks.length,
        averageBid,
        averageVor,
        vorPerDollar: averageBid && averageVor !== null ? averageVor / averageBid : null,
        bestPlayer: tierPicks
          .slice()
          .sort((first, second) => second.valueOverReplacement - first.valueOverReplacement)[0],
      };
    }).filter((row) => row.count);

    return [position, rows];
  }));
}

function buildAuctionManagerIdentity(picks, manager) {
  const managerPicks = picks.filter((pick) => (pick.managers || [pick.manager]).includes(manager));
  if (!managerPicks.length) {
    return null;
  }

  const totalSpend = sum(managerPicks.map((pick) => pick.bidAmount));
  const positionSpend = POSITION_LAB_POSITIONS.map((position) => {
    const positionPicks = managerPicks.filter((pick) => pick.position === position);
    const spend = sum(positionPicks.map((pick) => pick.bidAmount));
    const points = sum(positionPicks.map((pick) => pick.fantasyPoints));
    return {
      position,
      spend,
      count: positionPicks.length,
      spendShare: totalSpend ? spend / totalSpend : null,
      averageBid: average(positionPicks.map((pick) => pick.bidAmount)),
      pointsPerDollar: spend ? points / spend : null,
    };
  }).sort((first, second) => second.spend - first.spend);
  const favorite = positionSpend[0];
  const bestValue = [...positionSpend]
    .filter((row) => row.spend > 0)
    .sort((first, second) => second.pointsPerDollar - first.pointsPerDollar)[0];
  const expensivePicks = managerPicks.filter((pick) => pick.bidAmount >= 40);
  const cheapPicks = managerPicks.filter((pick) => pick.bidAmount <= 9);
  const draftYears = [...new Set(managerPicks.map((pick) => pick.year))].sort();
  const profile = {
    manager,
    draftCount: draftYears.length,
    years: draftYears,
    pickCount: managerPicks.length,
    averageSpend: average(managerPicks.map((pick) => pick.bidAmount)),
    starsSpendShare: totalSpend ? sum(expensivePicks.map((pick) => pick.bidAmount)) / totalSpend : null,
    cheapPickShare: managerPicks.length ? cheapPicks.length / managerPicks.length : null,
    favorite,
    bestValue,
    positionSpend,
  };
  profile.traits = getAuctionManagerTraits(profile);
  return profile;
}

function renderAuctionReplacementCard(position, rows) {
  const replacement = rows.find((row) => row.isReplacement);
  return `
    <article class="position-card auction-baseline-card">
      <div class="position-card__heading">
        <h3>${escapeHtml(position)}${escapeHtml(POSITION_STARTER_HIT_TARGETS[position])}</h3>
        <small>replacement line</small>
      </div>
      <strong>${formatNumber(replacement?.averagePoints)} pts</strong>
      <div class="auction-baseline-card__meta">
        <span>${formatDollars(replacement?.averageBid)} avg cost</span>
        <span>${formatNumber(replacement?.dropFromTop)} pts from top</span>
      </div>
    </article>
  `;
}

function renderAuctionVorTierCard(position, rows) {
  return `
    <article class="position-card">
      <div class="position-card__heading">
        <h3>${escapeHtml(position)} VOR tiers</h3>
        <small>Baseline = ${escapeHtml(position)}${escapeHtml(POSITION_STARTER_HIT_TARGETS[position])} each season</small>
      </div>
      <div class="position-table">
        <div class="position-table__row position-table__row--vor position-table__row--heading">
          <span>Finish</span>
          <span>Avg $</span>
          <span>Avg VOR</span>
          <span>VOR/$</span>
          <span>Best</span>
        </div>
        ${rows.map((row) => `
          <div class="position-table__row position-table__row--vor">
            <span>${escapeHtml(row.label)} <small>${escapeHtml(row.count)} picks</small></span>
            <strong>${formatDollars(row.averageBid)}</strong>
            <span>${formatSignedNumber(row.averageVor)}</span>
            <span>${formatSignedNumber(row.vorPerDollar, 2)}</span>
            <span>${escapeHtml(formatPlayerShort(row.bestPlayer))}</span>
          </div>
        `).join('')}
      </div>
    </article>
  `;
}

function getReplacementPointsByYearPosition(picks) {
  const groups = groupBy(picks, (pick) => `${pick.year}-${pick.position}`);
  return Object.fromEntries(Object.entries(groups).map(([key, group]) => {
    const position = key.split('-')[1];
    const replacementRank = POSITION_STARTER_HIT_TARGETS[position];
    const replacementPick = group.find((pick) => pick.positionRank === replacementRank);
    return [key, replacementPick?.fantasyPoints ?? null];
  }));
}

function formatPlayerShort(pick) {
  if (!pick) {
    return '—';
  }

  return `${pick.playerName} (${pick.year})`;
}

function getBestVorTier(vorTiers) {
  return POSITION_LAB_POSITIONS
    .flatMap((position) => (vorTiers[position] || []).map((row) => ({ ...row, position })))
    .filter((row) => row.count >= AUCTION_BASELINE_MIN_SAMPLE)
    .sort((first, second) => second.averageVor - first.averageVor || second.vorPerDollar - first.vorPerDollar)[0] || null;
}

function buildAuctionTakeaways(discountZones, dangerZones, vorTiers) {
  const allVorRows = POSITION_LAB_POSITIONS
    .flatMap((position) => (vorTiers[position] || []).map((row) => ({ ...row, position })))
    .filter((row) => row.count >= AUCTION_BASELINE_MIN_SAMPLE);
  const bestEdge = getBestVorTier(vorTiers);
  const bestEfficiency = allVorRows
    .filter((row) => row.averageVor > 0 && Number.isFinite(row.vorPerDollar))
    .sort((first, second) => second.vorPerDollar - first.vorPerDollar || second.averageVor - first.averageVor)[0];
  const bestTierDown = discountZones[0];
  const dangerZone = dangerZones[0];

  return [
    {
      label: 'Best raw edge',
      title: bestEdge ? `${bestEdge.position} ${bestEdge.label}` : '—',
      detail: bestEdge ? `${formatSignedNumber(bestEdge.averageVor)} avg VOR · ${formatDollars(bestEdge.averageBid)} avg` : 'Not enough data yet',
    },
    {
      label: 'Best efficiency',
      title: bestEfficiency ? `${bestEfficiency.position} ${bestEfficiency.label}` : '—',
      detail: bestEfficiency ? `${formatSignedNumber(bestEfficiency.vorPerDollar, 2)} VOR/$ · ${formatSignedNumber(bestEfficiency.averageVor)} avg VOR` : 'Not enough data yet',
    },
    {
      label: 'Best tier down',
      title: bestTierDown ? `${bestTierDown.position} ${bestTierDown.label}` : '—',
      detail: bestTierDown ? `${formatDollars(Math.abs(bestTierDown.costDelta))} cheaper than base · ${formatSignedNumber(bestTierDown.pointDelta)} pts` : 'No clear discount tier',
    },
    {
      label: 'Most fragile spend',
      title: dangerZone ? `${dangerZone.position} ${dangerZone.label}` : '—',
      detail: dangerZone ? `${formatPercent(dangerZone.impactHitRate)} impact rate · ${formatDollars(dangerZone.averageBid)} avg` : 'No clear danger tier',
    },
  ];
}

function renderAuctionTakeaways(takeaways) {
  return takeaways.map((item) => `
    <article class="auction-takeaway-card">
      <span>${escapeHtml(item.label)}</span>
      <strong>${escapeHtml(item.title)}</strong>
      <small>${escapeHtml(item.detail)}</small>
    </article>
  `).join('');
}

function buildAuctionStrategies(tiersByPosition, vorTiers, discountZones, dangerZones) {
  return POSITION_LAB_POSITIONS.map((position) => {
    const positionVorRows = (vorTiers[position] || []).filter((row) => row.count >= AUCTION_BASELINE_MIN_SAMPLE);
    const bestEdge = positionVorRows
      .slice()
      .sort((first, second) => second.averageVor - first.averageVor || second.vorPerDollar - first.vorPerDollar)[0];
    const bestEfficiency = positionVorRows
      .filter((row) => row.averageVor > 0 && Number.isFinite(row.vorPerDollar))
      .slice()
      .sort((first, second) => second.vorPerDollar - first.vorPerDollar || second.averageVor - first.averageVor)[0];
    const discount = discountZones.find((row) => row.position === position);
    const danger = dangerZones.find((row) => row.position === position);
    const premium = (tiersByPosition[position] || [])
      .filter((row) => row.averageBid >= 20 && !row.isThinSample)
      .sort((first, second) => second.impactHitRate - first.impactHitRate || second.averagePoints - first.averagePoints)[0];

    return {
      position,
      title: getAuctionStrategyTitle(position, bestEdge, bestEfficiency, danger),
      plan: getAuctionStrategyPlan(position, bestEdge, bestEfficiency, discount, danger),
      targets: [
        bestEdge ? `Buy edge: ${position} ${bestEdge.label} around ${formatDollars(bestEdge.averageBid)}` : null,
        bestEfficiency ? `Efficient tier: ${bestEfficiency.label} at ${formatSignedNumber(bestEfficiency.vorPerDollar, 2)} VOR/$` : null,
        premium ? `Premium check: ${premium.label} has ${formatPercent(premium.impactHitRate)} impact rate` : null,
      ].filter(Boolean),
      avoid: danger ? `Avoid forcing ${danger.label}: ${formatPercent(danger.impactHitRate)} impact rate at ${formatDollars(danger.averageBid)} avg.` : 'No obvious avoid tier in the current sample.',
      pivot: discount ? `Pivot point: ${discount.label} saved ${formatDollars(Math.abs(discount.costDelta))} vs baseline for ${formatSignedNumber(discount.pointDelta)} pts.` : 'No clean tier-down discount in this sample.',
    };
  });
}

function getAuctionStrategyTitle(position, bestEdge, bestEfficiency, danger) {
  if (position === 'TE') {
    return bestEdge?.label === 'TE1-3' ? 'Elite or cheap' : 'Keep TE flexible';
  }

  if (danger?.impactHitRate !== null && danger.impactHitRate < 0.15 && danger.averageBid >= 20) {
    return `${position}: avoid the middle`;
  }

  if (bestEdge && bestEfficiency && bestEdge.label === bestEfficiency.label) {
    return `${position}: pay for the clean tier`;
  }

  return `${position}: buy edge, then pivot`;
}

function getAuctionStrategyPlan(position, bestEdge, bestEfficiency, discount, danger) {
  if (!bestEdge) {
    return 'Treat this position as price-sensitive until more data fills in.';
  }

  if (position === 'WR') {
    return `WR has enough depth to tier down when prices spike. Start with ${bestEdge.label} for ceiling, but use ${bestEfficiency?.label || discount?.label || 'later tiers'} as the value pool.`;
  }

  if (position === 'RB') {
    return `RB edge is real at the top but falls off quickly. Pay only when the room gives you a path to ${bestEdge.label}; otherwise avoid chasing fragile tiers.`;
  }

  if (position === 'QB') {
    return `QB creates replacement edge in superflex, but the price still matters. Target ${bestEdge.label}, then pivot if the room pushes past historical cost.`;
  }

  return `TE is thin. Buy ${bestEdge.label} only if the cost is controlled; otherwise keep the spend light and avoid replacement-level prices.`;
}

function renderAuctionStrategies(strategies) {
  return strategies.map((strategy) => `
    <article class="auction-strategy-card">
      <div>
        <span>${escapeHtml(strategy.position)}</span>
        <h3>${escapeHtml(strategy.title)}</h3>
      </div>
      <p>${escapeHtml(strategy.plan)}</p>
      <div class="auction-strategy-card__rules">
        ${strategy.targets.map((target) => `<small>${escapeHtml(target)}</small>`).join('')}
        <small>${escapeHtml(strategy.pivot)}</small>
        <small>${escapeHtml(strategy.avoid)}</small>
      </div>
    </article>
  `).join('');
}

function getAuctionManagerTraits(profile) {
  const traits = [];
  if (profile.starsSpendShare >= 0.45) {
    traits.push('Star-heavy build');
  } else if (profile.starsSpendShare <= 0.25) {
    traits.push('Avoids premium bids');
  } else {
    traits.push('Balanced premium spend');
  }

  if (profile.cheapPickShare >= 0.58) {
    traits.push('Bench-volume drafter');
  } else if (profile.cheapPickShare <= 0.38) {
    traits.push('Concentrated roster spend');
  }

  if (profile.favorite?.spendShare >= 0.34) {
    traits.push(`${profile.favorite.position}-leaning market`);
  }

  if (profile.bestValue?.position) {
    traits.push(`Best return at ${profile.bestValue.position}`);
  }

  return traits.slice(0, 4);
}

function renderAuctionManagerIdentityCard(profile) {
  return `
    <article class="profile-draft-card">
      <div class="profile-draft-card__summary">
        <div>
          <p class="eyebrow">2022-2025 auction identity</p>
          <h3>${escapeHtml(profile.traits[0] || 'Draft identity')}</h3>
          <small>${escapeHtml(profile.draftCount)} drafts · ${escapeHtml(profile.pickCount)} QB/RB/WR/TE picks · years ${escapeHtml(profile.years.join(', '))}</small>
        </div>
        <div class="profile-draft-card__stats">
          <div><span>Avg pick</span><strong>${formatDollars(profile.averageSpend)}</strong></div>
          <div><span>$40+ spend</span><strong>${formatPercent(profile.starsSpendShare)}</strong></div>
          <div><span>$1-9 picks</span><strong>${formatPercent(profile.cheapPickShare)}</strong></div>
          <div><span>Best return</span><strong>${escapeHtml(profile.bestValue?.position || '—')} ${formatNumber(profile.bestValue?.pointsPerDollar, 2)}</strong></div>
        </div>
      </div>
      <div class="profile-draft-traits">
        ${profile.traits.map((trait) => `<span>${escapeHtml(trait)}</span>`).join('')}
      </div>
      <div class="profile-position-bars">
        ${profile.positionSpend.map((row) => `
          <div class="profile-position-bar">
            <div>
              <strong>${escapeHtml(row.position)}</strong>
              <span>${formatPercent(row.spendShare)} spend · ${escapeHtml(row.count)} picks · ${formatNumber(row.pointsPerDollar, 2)} pts/$</span>
            </div>
            <div class="profile-position-bar__track">
              <span style="width: ${escapeHtml(Math.round((row.spendShare || 0) * 100))}%"></span>
            </div>
          </div>
        `).join('')}
      </div>
    </article>
  `;
}

function getAuctionBaselineRow(rows) {
  return rows.find((row) => row.count >= AUCTION_BASELINE_MIN_SAMPLE)
    || rows.find((row) => row.count > AUCTION_THIN_SAMPLE_MAX)
    || rows[0]
    || null;
}

function getAuctionDiscountZones(rows) {
  return rows
    .filter((row) => !row.isThinSample && !row.isBaseline && row.costDelta < 0 && row.pointDelta !== null && row.pointDeltaPerDollarDelta !== null)
    .sort((first, second) => second.pointDeltaPerDollarDelta - first.pointDeltaPerDollarDelta || second.pointDelta - first.pointDelta || Math.abs(second.costDelta) - Math.abs(first.costDelta));
}

function getAuctionDangerZones(rows) {
  return rows
    .filter((row) => !row.isThinSample && row.averageBid >= 10 && row.impactHitRate !== null)
    .sort((first, second) => first.impactHitRate - second.impactHitRate || first.averagePoints - second.averagePoints);
}

function getPositionLabPicks(draftHistory) {
  const picks = [];
  (draftHistory?.seasons || [])
    .filter((season) => Number(season.year) >= DRAFT_ANALYTICS_START_YEAR && Number(season.year) <= DRAFT_ANALYTICS_END_YEAR)
    .forEach((season) => {
      (season.picks || []).forEach((pick) => {
        const position = normalizePosition(pick.position);
        const points = Number(pick.fantasyPoints);
        if (!POSITION_LAB_POSITIONS.includes(position) || !Number.isFinite(points)) {
          return;
        }

        const bidAmount = pick.bidAmount === null || pick.bidAmount === undefined ? null : Number(pick.bidAmount);
        picks.push({
          year: Number(season.year),
          position,
          playerName: pick.playerName || 'Unknown player',
          manager: pick.profileManagers?.join(' / ') || pick.manager || 'Unknown',
          managers: pick.profileManagers?.length ? pick.profileManagers : [pick.manager || 'Unknown'],
          bidAmount,
          fantasyPoints: points,
          keeper: Boolean(pick.keeper),
          priceEligible: !pick.keeper && Number.isFinite(bidAmount),
        });
      });
    });

  const groups = groupBy(picks, (pick) => `${pick.year}-${pick.position}`);
  Object.values(groups).forEach((group) => {
    group
      .sort((first, second) => second.fantasyPoints - first.fantasyPoints)
      .forEach((pick, index) => {
        pick.positionRank = index + 1;
      });
  });

  return picks;
}

function normalizePosition(position) {
  return position === 'OP' ? 'QB' : position;
}

function buildPositionPriceCurves(picks) {
  return Object.fromEntries(POSITION_LAB_POSITIONS.map((position) => {
    const positionPicks = picks.filter((pick) => pick.position === position);
    const rows = POSITION_FINISH_TIERS[position].map((tier) => {
      const tierPicks = positionPicks.filter((pick) => pick.positionRank >= tier.min && pick.positionRank <= tier.max);
      return {
        label: tier.label,
        count: tierPicks.length,
        averageBid: average(tierPicks.map((pick) => pick.bidAmount)),
        averagePoints: average(tierPicks.map((pick) => pick.fantasyPoints)),
      };
    });
    return [position, rows];
  }));
}

function buildPositionHitRates(picks) {
  return Object.fromEntries(POSITION_LAB_POSITIONS.map((position) => {
    const starterRank = POSITION_STARTER_HIT_TARGETS[position];
    const impactRank = POSITION_IMPACT_HIT_TARGETS[position];
    const positionPicks = picks.filter((pick) => pick.position === position);
    const rows = POSITION_SPEND_TIERS.map((tier) => {
      const tierPicks = positionPicks.filter((pick) => pick.bidAmount >= tier.min && pick.bidAmount <= tier.max);
      const starterHits = tierPicks.filter((pick) => pick.positionRank <= starterRank);
      const starterMisses = tierPicks.filter((pick) => pick.positionRank > starterRank);
      const impactHits = tierPicks.filter((pick) => pick.positionRank <= impactRank);
      return {
        label: tier.label,
        count: tierPicks.length,
        starterHitCount: starterHits.length,
        starterHitRate: tierPicks.length ? starterHits.length / tierPicks.length : null,
        impactHitCount: impactHits.length,
        impactHitRate: tierPicks.length ? impactHits.length / tierPicks.length : null,
        hitAverageFinish: average(starterHits.map((pick) => pick.positionRank)),
        missAverageFinish: average(starterMisses.map((pick) => pick.positionRank)),
      };
    }).filter((row) => row.count);

    return [position, rows];
  }));
}

function buildPositionScarcity(picks) {
  return Object.fromEntries(POSITION_LAB_POSITIONS.map((position) => {
    const positionPicks = picks.filter((pick) => pick.position === position);
    const byYear = groupBy(positionPicks, (pick) => pick.year);
    const rows = POSITION_SCARCITY_RANKS[position].map((rank) => {
      const rankPicks = Object.values(byYear)
        .map((yearPicks) => yearPicks.find((pick) => pick.positionRank === rank))
        .filter(Boolean);
      return {
        label: `${position}${rank}`,
        rank,
        averagePoints: average(rankPicks.map((pick) => pick.fantasyPoints)),
      };
    });
    const topAverage = rows[0]?.averagePoints || 0;
    rows.forEach((row) => {
      row.drop = row.averagePoints === null ? null : topAverage - row.averagePoints;
    });
    return [position, rows];
  }));
}

function renderPositionPriceCard(position, rows) {
  return `
    <article class="position-card">
      <h3>${escapeHtml(position)}</h3>
      <div class="position-table">
        <div class="position-table__row position-table__row--heading">
          <span>Finish</span>
          <span>Avg $</span>
          <span>Avg pts</span>
          <span>N</span>
        </div>
        ${rows.map((row) => `
          <div class="position-table__row">
            <span>${escapeHtml(row.label)}</span>
            <strong>${formatDollars(row.averageBid)}</strong>
            <span>${formatNumber(row.averagePoints)}</span>
            <span>${escapeHtml(row.count)}</span>
          </div>
        `).join('')}
      </div>
    </article>
  `;
}

function renderPositionHitRateCard(position, rows) {
  const starterTarget = `${position}${POSITION_STARTER_HIT_TARGETS[position]}`;
  const impactTarget = `${position}${POSITION_IMPACT_HIT_TARGETS[position]}`;
  return `
    <article class="position-card">
      <div class="position-card__heading">
        <h3>${escapeHtml(position)} hit rate</h3>
        <small>Starter = ${escapeHtml(starterTarget)} · Impact = ${escapeHtml(impactTarget)}</small>
      </div>
      <div class="position-table">
        <div class="position-table__row position-table__row--heading position-table__row--hit-rate">
          <span>Spend</span>
          <span>Starter</span>
          <span>Impact</span>
          <span>H avg</span>
          <span>M avg</span>
        </div>
        ${rows.map((row) => `
          <div class="position-table__row position-table__row--hit-rate">
            <span>${escapeHtml(row.label)}</span>
            <strong>${formatPercent(row.starterHitRate)} <small>${escapeHtml(row.starterHitCount)} / ${escapeHtml(row.count)}</small></strong>
            <strong>${formatPercent(row.impactHitRate)} <small>${escapeHtml(row.impactHitCount)} / ${escapeHtml(row.count)}</small></strong>
            <span>${formatPositionFinish(position, row.hitAverageFinish)}</span>
            <span>${formatPositionFinish(position, row.missAverageFinish)}</span>
          </div>
        `).join('')}
      </div>
    </article>
  `;
}

function renderPositionScarcityCard(position, rows) {
  return `
    <article class="position-card position-card--scarcity">
      <h3>${escapeHtml(position)} scarcity</h3>
      <div class="position-table">
        <div class="position-table__row position-table__row--heading position-table__row--scarcity">
          <span>Rank</span>
          <span>Avg pts</span>
          <span>Drop</span>
        </div>
        ${rows.map((row) => `
          <div class="position-table__row position-table__row--scarcity">
            <span>${escapeHtml(row.label)}</span>
            <strong>${formatNumber(row.averagePoints)}</strong>
            <span>${row.drop === null ? '—' : formatNumber(row.drop)}</span>
          </div>
        `).join('')}
      </div>
    </article>
  `;
}

function getBestMarketTier(priceCurves) {
  return POSITION_LAB_POSITIONS
    .map((position) => ({ position, ...(priceCurves[position]?.[0] || {}) }))
    .filter((row) => row.count)
    .sort((first, second) => first.averageBid - second.averageBid)[0] || null;
}

function getBiggestScarcityDrop(scarcity) {
  return POSITION_LAB_POSITIONS
    .map((position) => {
      const rows = scarcity[position] || [];
      const targetRow = rows[rows.length - 2] || rows[rows.length - 1];
      return targetRow ? { position, ...targetRow } : null;
    })
    .filter(Boolean)
    .sort((first, second) => second.drop - first.drop)[0] || null;
}

function groupBy(items, keyGetter) {
  return items.reduce((groups, item) => {
    const key = keyGetter(item);
    groups[key] = groups[key] || [];
    groups[key].push(item);
    return groups;
  }, {});
}

function average(values) {
  const finiteValues = values.filter((value) => Number.isFinite(Number(value))).map(Number);
  if (!finiteValues.length) {
    return null;
  }

  return finiteValues.reduce((sum, value) => sum + value, 0) / finiteValues.length;
}

function sum(values) {
  return values
    .filter((value) => Number.isFinite(Number(value)))
    .map(Number)
    .reduce((total, value) => total + value, 0);
}

function formatDollars(value) {
  return value === null || value === undefined ? '—' : `$${Math.round(Number(value))}`;
}

function formatSignedDollars(value) {
  if (value === null || value === undefined) {
    return '—';
  }

  const number = Math.round(Number(value));
  return `${number > 0 ? '+' : ''}$${number}`;
}

function formatPositionFinish(position, value) {
  return value === null || value === undefined ? '—' : `${position}${formatNumber(value, 1)}`;
}

function renderDraftRoiRows(rows, renderer) {
  return rows.length ? rows.map(renderer).join('') : '<p class="empty-state">No matching draft value data.</p>';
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
    if (profileDraftIdentity) profileDraftIdentity.innerHTML = '';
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
  renderProfileDraftIdentity(profile.owner);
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

function renderProfileDraftIdentity(ownerName) {
  if (!profileDraftIdentity) {
    return;
  }

  const picks = getPositionLabPicks(currentData?.draftHistory).filter((pick) => pick.priceEligible);
  const identity = buildAuctionManagerIdentity(picks, ownerName);
  profileDraftIdentity.innerHTML = identity
    ? renderAuctionManagerIdentityCard(identity)
    : '<p class="empty-state">No 2022-2025 auction draft identity data for this manager yet.</p>';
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
