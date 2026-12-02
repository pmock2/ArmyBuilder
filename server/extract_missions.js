const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const htmlPath = path.join(rootDir, 'Mission Deck 2026-27 [Warhammer 40,000 11th edition].html');
const filesDir = path.join(rootDir, 'Mission Deck 2026-27 [Warhammer 40,000 11th edition]_files');
const outDataDir = path.join(rootDir, 'client', 'public', 'data');
const mapsDir = path.join(outDataDir, 'mission_maps');
const depMapsDir = path.join(mapsDir, 'deployments');
const layoutMapsDir = path.join(mapsDir, 'layouts');
const iconsDir = path.join(mapsDir, 'icons');

fs.mkdirSync(depMapsDir, { recursive: true });
fs.mkdirSync(layoutMapsDir, { recursive: true });
fs.mkdirSync(iconsDir, { recursive: true });

if (!fs.existsSync(htmlPath)) {
  console.error('Mission Deck HTML not found:', htmlPath);
  process.exit(1);
}

const html = fs.readFileSync(htmlPath, 'utf8');
const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]);
const genScript = scripts.find(s => s.includes('var CA7_PMMap') && s.includes('var ContentPM'));
if (!genScript) {
  console.error('Could not locate Mission Generator script in HTML.');
  process.exit(1);
}

// Safely evaluate only the static data arrays from the Wahapedia Mission Generator script
function extractVar(name) {
  const re = new RegExp(`var\\s+${name}\\s*=\\s*([\\s\\S]*?);\\r?\\n`);
  const m = genScript.match(re);
  if (!m) throw new Error(`Variable ${name} not found`);
  return Function(`"use strict"; return (${m[1]});`)();
}

const ContentDP = extractVar('ContentDP');
const ContentPM = extractVar('ContentPM');
const ContentSM = extractVar('ContentSM');
const ContentTW = extractVar('ContentTW');
const CA7_PMMap = extractVar('CA7_PMMap');
const CA7_Layouts = extractVar('CA7_Layouts');
const CA7_DPMap = extractVar('CA7_DPMap');

function cleanText(s) {
  return String(s || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>|<\/div>|<\/li>|<\/tr>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;|&lsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&ndash;/g, '–')
    .replace(/&mdash;/g, '—')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const DISPOSITIONS = [
  { id: 'TakeAndHold', name: 'Take and Hold', icon: 'TakeAndHold2.png', description: 'Press forward and secure your grip upon this warzone.' },
  { id: 'PurgeTheFoe', name: 'Purge the Foe', icon: 'PurgeTheFoe2.png', description: 'Demand only bloodshed and crush the enemy.' },
  { id: 'Disruption', name: 'Disruption', icon: 'Disruption2.png', description: 'Sabotage the enemy battle plan at all costs.' },
  { id: 'Reconnaissance', name: 'Reconnaissance', icon: 'Reconnaissance2.png', description: 'Deploy forward recon units to probe for threats and weaknesses.' },
  { id: 'PriorityAssets', name: 'Priority Assets', icon: 'PriorityAssets2.png', description: 'Prioritise the recovery, defence or destruction of strategic assets.' }
];

// Copy disposition icons
for (const d of DISPOSITIONS) {
  const src = path.join(filesDir, d.icon);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(iconsDir, d.icon));
  }
}

// Parse Primary Missions from ContentPM (25 cards)
const primaryMissions = ContentPM.map((cardHtml, idx) => {
  const nameMatch = cardHtml.match(/class="ca7Name"[^>]*>([\s\S]*?)<\/div>/i);
  const name = nameMatch ? cleanText(nameMatch[1]) : `Primary Mission ${idx + 1}`;
  const legendMatch = cardHtml.match(/class="[^"]*ca7Legend[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
  const fluff = legendMatch ? cleanText(legendMatch[1]) : '';
  const mapRow = CA7_PMMap.find(r => r.i === idx);

  // Extract structured action card if present
  const actionMatch = cardHtml.match(/class="caActWrap"[\s\S]*$/i) || cardHtml.match(/OBJECTIVE ACTION[\s\S]*$/i);
  const fullText = cleanText(cardHtml.replace(/<div class="ca7Head[\s\S]*?<\/div>\s*<\/div>/i, ''));

  return {
    index: idx,
    id: slugify(name),
    name,
    playerDisposition: mapRow?.p || '',
    opponentDisposition: mapRow?.o || '',
    fluff,
    fullText,
    hasObjectiveAction: Boolean(actionMatch)
  };
});

// Parse Deployments from CA7_DPMap (6 cards)
const deployments = CA7_DPMap.map(dp => {
  const fileName = path.basename(dp.u);
  const localSrc = path.join(filesDir, fileName);
  const localDst = path.join(depMapsDir, fileName);
  if (fs.existsSync(localSrc)) {
    fs.copyFileSync(localSrc, localDst);
  }
  return {
    index: dp.i,
    id: slugify(dp.n),
    name: dp.n,
    image: `data/mission_maps/deployments/${fileName}`
  };
});

// Parse Secondary Missions from ContentSM (18 cards)
const secondaryMissions = ContentSM.map((cardHtml, idx) => {
  const nameMatch = cardHtml.match(/class="ca7Name"[^>]*>([\s\S]*?)<\/div>/i);
  const name = nameMatch ? cleanText(nameMatch[1]) : `Secondary Mission ${idx + 1}`;
  const legendMatch = cardHtml.match(/class="[^"]*ca7Legend[^"]*"[^>]*>([\s\S]*?)<\/p>/i);
  const fluff = legendMatch ? cleanText(legendMatch[1]) : '';
  const fullText = cleanText(cardHtml.replace(/<div class="ca7Head[\s\S]*?<\/div>\s*<\/div>/i, ''));

  const isFixedEligible = /\bFIXED\b/.test(fullText) || /ca7Fixed|FixedIcon/i.test(cardHtml);
  const noRound1 = /If it is the first battle round/i.test(fullText);
  const conflictWith =
    /If the Cleanse Secondary Mission is active/i.test(fullText)
      ? 'cleanse'
      : /If the Plunder Secondary Mission is active/i.test(fullText)
      ? 'plunder'
      : null;

  return {
    index: idx,
    id: slugify(name),
    name,
    fluff,
    fullText,
    isFixedEligible,
    noRound1,
    conflictWith
  };
});

// Parse Twists from ContentTW (6 cards)
const twists = ContentTW.map((cardHtml, idx) => {
  const nameMatch = cardHtml.match(/class="ca7Name"[^>]*>([\s\S]*?)<\/div>/i);
  const name = nameMatch ? cleanText(nameMatch[1]) : `Twist ${idx + 1}`;
  const fullText = cleanText(cardHtml.replace(/<div class="ca7Head[\s\S]*?<\/div>\s*<\/div>/i, ''));
  return {
    index: idx,
    id: slugify(name),
    name,
    fullText
  };
});

// Collect all 45 Terrain Layouts
const layouts = [];
const layoutDownloadQueue = [];
for (const [pairKey, abc] of Object.entries(CA7_Layouts)) {
  const [dispA, dispB] = pairKey.split('|');
  for (const letter of ['A', 'B', 'C']) {
    const relUrl = abc[letter];
    if (!relUrl) continue;
    const fileName = path.basename(relUrl);
    const numMatch = fileName.match(/^(\d+)_/);
    const layoutNumber = numMatch ? Number(numMatch[1]) : 0;
    const prettyName = fileName
      .replace(/^\d+_/, '')
      .replace(/\.png$/i, '')
      .replace(/_/g, ' ');

    layouts.push({
      id: `layout-${layoutNumber || slugify(fileName)}`,
      number: layoutNumber,
      pairKey,
      dispositions: [dispA, dispB],
      letter,
      name: prettyName,
      fileName,
      image: `data/mission_maps/layouts/${fileName}`,
      remoteUrl: `https://wahapedia.ru${relUrl}`
    });

    layoutDownloadQueue.push({
      fileName,
      remoteUrl: `https://wahapedia.ru${relUrl}`
    });
  }
}
layouts.sort((a, b) => a.number - b.number);

async function syncLayoutImages() {
  let copied = 0;
  let downloaded = 0;
  let failed = 0;

  // Copy local ones first, download missing in batches of 6
  const toDownload = [];
  for (const item of layoutDownloadQueue) {
    const dst = path.join(layoutMapsDir, item.fileName);
    if (fs.existsSync(dst) && fs.statSync(dst).size > 10000) {
      copied++;
      continue;
    }
    const localSrc = path.join(filesDir, item.fileName);
    if (fs.existsSync(localSrc)) {
      fs.copyFileSync(localSrc, dst);
      copied++;
      continue;
    }
    toDownload.push(item);
  }

  for (let i = 0; i < toDownload.length; i += 6) {
    const batch = toDownload.slice(i, i + 6);
    await Promise.all(
      batch.map(async (item) => {
        try {
          const res = await fetch(item.remoteUrl);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const buf = Buffer.from(await res.arrayBuffer());
          fs.writeFileSync(path.join(layoutMapsDir, item.fileName), buf);
          downloaded++;
        } catch (err) {
          console.warn(`Failed to download ${item.fileName}: ${err.message}`);
          failed++;
        }
      })
    );
  }

  console.log(`Layout images ready: ${copied} local/cached, ${downloaded} downloaded, ${failed} failed.`);
}

async function main() {
  await syncLayoutImages();

  const missionDeck = {
    edition: '11th Edition',
    name: 'Mission Deck 2026-27',
    generatedAt: new Date().toISOString(),
    dispositions: DISPOSITIONS,
    primaryMissionMatrix: CA7_PMMap.map(r => ({
      playerDisposition: r.p,
      opponentDisposition: r.o,
      missionIndex: r.i,
      missionId: slugify(r.n),
      missionName: r.n
    })),
    primaryMissions,
    deployments,
    layouts: layouts.map(({ remoteUrl, ...rest }) => rest),
    secondaryMissions,
    twists
  };

  const outPath = path.join(outDataDir, 'mission_deck.json');
  fs.writeFileSync(outPath, JSON.stringify(missionDeck, null, 2), 'utf8');
  console.log(`Saved ${outPath}:`);
  console.log(`  - ${missionDeck.dispositions.length} Force Dispositions`);
  console.log(`  - ${missionDeck.primaryMissions.length} Primary Missions`);
  console.log(`  - ${missionDeck.deployments.length} Deployments`);
  console.log(`  - ${missionDeck.layouts.length} Terrain Layouts`);
  console.log(`  - ${missionDeck.secondaryMissions.length} Secondary Missions (${missionDeck.secondaryMissions.filter(s => s.noRound1).length} restricted R1, ${missionDeck.secondaryMissions.filter(s => s.isFixedEligible).length} Fixed-eligible)`);
  console.log(`  - ${missionDeck.twists.length} Twists`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
