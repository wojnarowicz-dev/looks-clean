// looks-clean — the neighbours.
//
// THIS IS THE MODULE THE TOOL EXISTS FOR. A linter carries its judgement with
// it: an empty catch is bad wherever it is found. Everything here is the
// opposite — nothing is bad in itself; a site is reported because the sites
// AROUND IT, doing the same job at the same level, do it differently.
//
// WHAT A LAYER IS. Two sites are neighbours when they are in the same place and
// belong to the same family of operation. Both halves matter:
//
//   * Same place. `saveOrder` and `saveProfile` sitting in one service file are
//     written by the same hand for the same caller under the same constraints.
//     If one has a deadline and the other has none, that is a difference
//     somebody has to have decided, and most of the time nobody did.
//   * Same kind. A `fetch` and a `JSON.parse` are not comparable. Grouping them
//     would produce a "convention" nobody holds, and deviation from it would be
//     noise.
//
// THE LADDER, AND WHY IT STOPS WHERE THE READER PUT IT.
//
//   --layer file (default)  the file, then the directory
//   --layer dir             the directory, then the whole scanned tree
//   --layer root            the whole scanned tree
//
// Real projects are not uniform: one file has eleven supabase calls and the
// next has two. Fixing the layer at "file" leaves the second file with a group
// of two, no comparison possible, and no finding — reported as nothing to see.
// So a group too small to speak is retried one rung out.
//
// A GROUP WITH NO CONVENTION IS RETRIED THE SAME WAY, and for the same reason.
// There are two ways for a layer to have nothing to say, and only one of them
// used to climb:
//
//   too few peers   — the group is smaller than minpop, so no comparison exists
//   no convention   — the group is big enough and every member does it this way
//
// Both are the same sentence about the same site: THIS LAYER CANNOT ANSWER THE
// QUESTION. Stopping at the first rung that merely reaches minpop answered a
// different question — "do this file's four handlers disagree" — and went
// silent when they agreed, while the directory around them disagreed loudly.
//
// Measured on one file of a Java tree: four handlers over the file system, all
// four collapsing a failed read to an empty list. Four is enough to speak, so
// the ladder stopped there, found no convention, and said nothing — while one
// directory out, 3 of 23 handlers on the same family carry their outcome. The
// deviation was real, the evidence was one rung away, and the tool had already
// stopped looking.
//
// WHAT A CONVENTION IS belongs to the rule, not here: a deadline for rule 3, a
// trace for rule 1, a distinguishable answer for rules 2 and 4. Each rule hands
// in the predicate, so this module still knows nothing about what it groups.
//
// The whole tree is a real layer for some projects and a meaningless one for
// others, so it is never reached by accident. On a tree of Deno edge functions
// — one file per directory — the first version of this found nothing at all:
// every file held one `fetch`, every directory held one file, and three
// unguarded fetches never met the four guarded ones a directory away. That rung
// exists because that tree exists. It stays behind an explicit flag because at
// project scale "9 of 400 reads have a deadline" is a fact about the codebase
// rather than about this call, and every site becomes a deviation from
// everything else.
//
// WHICHEVER RUNG SPOKE IS PRINTED WITH THE FINDING. A comparison whose scope
// the reader cannot see is a comparison they cannot check.
import path from 'node:path';

/** @typedef {import('./types.mjs').LayerMode} LayerMode */

/**
 * @typedef {object} LayerSite
 * @property {string} file
 * @property {string} [_disc]
 */

/**
 * @template {LayerSite} T
 * @typedef {object} GroupOptions
 * @property {(site: T) => string | null | undefined} keyOf
 * @property {number} [minpop]
 * @property {LayerMode | string} [mode]
 * @property {((members: T[]) => boolean) | null} [hasConvention]
 */

/**
 * @template T
 * @typedef {object} PeerMatch
 * @property {T[]} members
 * @property {string} kind
 * @property {string} name
 * @property {string} disc
 * @property {boolean} tooFew
 * @property {boolean} noConvention
 */

/** @param {unknown} f */
const dirOf = f => {
  const d = path.dirname(String(f)).replace(/\\/g, '/');
  return d === '.' ? '.' : d;
};

// A group key no real path can collide with. It carries the NUL that the
// snapshot fingerprint uses as a separator, for the same reason: a path can
// contain a space, a slash or a colon, and none of them can contain this.
const ROOT_KEY = String.fromCharCode(0) + 'root';

/**
 * @template {LayerSite} T
 * @param {T[]} sites
 * @param {GroupOptions<T>} options
 */
export function groupPeers(sites, options) {
  const { keyOf, minpop = 3, mode = 'file', hasConvention = null } = options;
  /** @type {Map<string, T[]>} */
  const byFile = new Map();
  /** @type {Map<string, T[]>} */
  const byDir = new Map();
  /** @type {Map<string, T[]>} */
  const byRoot = new Map();

  /**
   * @param {Map<string, T[]>} map
   * @param {string} k
   * @param {T} s
   */
  const add = (map, k, s) => {
    let a = map.get(k);
    if (!a) { a = []; map.set(k, a); }
    a.push(s);
  };

  for (const s of sites) {
    const disc = keyOf(s);
    if (disc === null || disc === undefined) continue;
    s._disc = disc;
    add(byFile, s.file + ' ' + disc, s);
    add(byDir, dirOf(s.file) + ' ' + disc, s);
    add(byRoot, ROOT_KEY + ' ' + disc, s);
  }

  const FIRST = mode === 'root' ? 2 : mode === 'dir' ? 1 : 0;
  const LAST = mode === 'file' ? 1 : 2;      // 'file' never climbs to the root rung

  /**
   * The narrowest group at or above the starting rung that both reaches minpop
   * AND has something to compare against. Never returns null for a site that has
   * a discriminator: a site the tool declined to judge must be able to say so,
   * because "passed over" and "checked and fine" must not look alike.
   *
   * When no rung qualifies, the group handed back is the narrowest one that was
   * at least big enough — so the skip the rule reports names the tightest group
   * actually examined — with `noConvention` set. If not even that exists, the
   * widest available group comes back with `tooFew` set.
   */
  /**
   * @param {T} site
   * @returns {PeerMatch<T> | null}
   */
  function peersOf(site) {
    const disc = site._disc;
    if (disc === null || disc === undefined) return null;

    const rungs = [
      { members: byFile.get(site.file + ' ' + disc) || [], kind: 'file', name: site.file },
      { members: byDir.get(dirOf(site.file) + ' ' + disc) || [], kind: 'dir', name: dirOf(site.file) + '/' },
      { members: byRoot.get(ROOT_KEY + ' ' + disc) || [], kind: 'root', name: 'the scanned tree' },
    ].slice(FIRST, LAST + 1);

    /** @type {{ members: T[], kind: string, name: string } | null} */
    let bigEnough = null;
    for (const r of rungs) {
      if (r.members.length < minpop) continue;
      if (!bigEnough) bigEnough = r;
      if (!hasConvention || hasConvention(r.members))
        return { ...r, disc, tooFew: false, noConvention: false };
    }

    if (bigEnough) return { ...bigEnough, disc, tooFew: false, noConvention: true };

    const first = rungs[0] ?? { members: /** @type {T[]} */ ([]), kind: 'file', name: site.file };
    const widest = rungs.reduce((a, b) => (b.members.length > a.members.length ? b : a), first);
    return { ...widest, disc, tooFew: true, noConvention: false };
  }

  return { peersOf, byFile, byDir, byRoot };
}

/**
 * @param {{ kind: string, name: string }} peers
 * @param {(key: string, ...args: unknown[]) => string} t
 * @returns {string}
 */
export function layerLabel(peers, t) {
  if (peers.kind === 'root') return t('layerRoot');
  return (peers.kind === 'dir' ? t('layerDir') : t('layerFile')) + ' ' + peers.name;
}
