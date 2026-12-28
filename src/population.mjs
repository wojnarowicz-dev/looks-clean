// looks-clean — one judgement of "was there anything to compare against".
//
// WHY THIS IS ITS OWN MODULE, AND WHY IT IS THE FIRST ONE WRITTEN. Three of the
// four rules here are comparisons against neighbours. A comparison with no
// neighbours produces zero findings, and zero findings printed without a word
// is indistinguishable from a clean project. That is the tool's own subject
// matter turned on itself: an empty directory answering `sites=0` reads exactly
// like a codebase with nothing wrong in it.
//
// So every exit through "nothing to report" passes through here and says which
// of the two it was.
import { t } from './lang.mjs';
import { extensionsSpaced, pagesSpaced } from './languages.mjs';

/**
 * @param {number} count
 * @param {string} kind
 * @param {string | undefined} root
 * @returns {string | null}
 */
export function noSourcesIn(count, kind, root) {
  if (count > 0) return null;
  return t('noSourcesFound', kind, root) + '\n' + t('noSourcesHint', extensionsSpaced(), pagesSpaced());
}

/**
 * @param {number} sites
 * @param {number} compared
 * @param {number} peersNeeded
 * @returns {string | null}
 */
export function noPopulation(sites, compared, peersNeeded) {
  if (compared > 0) return null;
  return t('noPopulation', sites, peersNeeded) + '\n' + t('noPopulationHint');
}

/**
 * @param {number} peers
 * @param {number} threshold
 * @returns {string | null}
 */
export function tooFewPeers(peers, threshold) {
  if (peers >= threshold) return null;
  return t('tooFewPeers', peers, threshold);
}
