// Extracted from the upstream helpers.ts; browser-only subset.
import {hasLabel, type EpicLabels} from './epicLabels.ts';
const EPIC_BUY_BUTTON_SELECTOR = '[data-testid="purchase-cta-button"], button[class*="_sidebarBuyButton_"]';
function findEpicBuyButtonsByLabel(root: Document | HTMLElement, labels: ReadonlySet<string>): HTMLButtonElement[] {
    const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>(EPIC_BUY_BUTTON_SELECTOR));
    return buttons.filter((btn) => hasLabel(labels, btn.textContent ?? ''));
}

export function findEpicGetButton(root: Document | HTMLElement, labels: EpicLabels): HTMLButtonElement | null {
    return findEpicBuyButtonsByLabel(root, labels.get)[0] ?? null;
}

// Only the buy button itself saying so counts: no buy button at all means the
// page changed (or never rendered), which is a failure to retry.
export function isEpicGameOwned(root: Document | HTMLElement, labels: EpicLabels): boolean {
    return findEpicBuyButtonsByLabel(root, labels.owned).length > 0;
}

// An owned add-on's button counts too.
export function countEpicOwnedButtons(root: Document | HTMLElement, labels: EpicLabels): number {
    return findEpicBuyButtonsByLabel(root, labels.owned).length;
}

// Epic's pages always carry a 0x0 hCaptcha frame, and a solved challenge's frame keeps its size but
// is hidden, so only a sized, visible frame means a challenge is waiting for a person.
export function isCaptchaShown(root: Document | HTMLElement): boolean {
    return Array.from(root.querySelectorAll<HTMLIFrameElement>('iframe[src*="hcaptcha.com"]')).some((frame) => {
        const rect = frame.getBoundingClientRect();
        const view = frame.ownerDocument.defaultView;
        const isHidden = view?.getComputedStyle(frame).visibility === 'hidden';
        return rect.width > 0 && rect.height > 0 && !isHidden;
    });
}

// Epic's checkout is a same-origin iframe inside a dialog with no stable container around it;
// cross-origin frames such as hCaptcha's are skipped.
export function sameOriginFrameDocuments(root: Document): Document[] {
    return Array.from(root.querySelectorAll('iframe')).flatMap((frame) => {
        try {
            return frame.contentDocument ? [frame.contentDocument] : [];
        } catch {
            return []; // cross-origin
        }
    });
}

