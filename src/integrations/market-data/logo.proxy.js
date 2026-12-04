import ApiError from "../../utils/ApiError.js";

/*
 * Company logos come from Finnhub's CDN, which sends "Cache-Control: no-store", so browsers
 * download every logo again (25–100 KB each) on every page view. We fetch each logo once,
 * keep it in memory, and serve it with a long cache lifetime so the browser keeps it too.
 *
 * Only Finnhub's logo URLs are accepted, so this can't be used to fetch arbitrary sites.
 */

const ALLOWED_HOST = "static2.finnhub.io";
const ALLOWED_PATH = "/file/";
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ENTRIES = 500;
const TIMEOUT_MS = 8000;

const cache = new Map(); // url -> { body: Buffer, type: string }
const inflight = new Map();

const parseLogoUrl = (raw) => {
    let url;
    try {
        url = new URL(String(raw ?? ""));
    } catch {
        throw new ApiError(400, "A valid logo url is required");
    }
    if (url.protocol !== "https:" || url.hostname !== ALLOWED_HOST || !url.pathname.startsWith(ALLOWED_PATH) || url.search || url.username) {
        throw new ApiError(400, "Only Finnhub logo URLs are supported");
    }
    return url.href;
};

const download = async (href) => {
    let res;
    try {
        res = await fetch(href, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
        throw new ApiError(502, "Couldn't load the logo");
    }
    if (!res.ok) throw new ApiError(404, "Logo not found");

    const type = res.headers.get("content-type") ?? "";
    if (!type.startsWith("image/")) throw new ApiError(502, "Logo is not an image");

    const body = Buffer.from(await res.arrayBuffer());
    if (body.length > MAX_BYTES) throw new ApiError(502, "Logo is too large");
    return { body, type };
};

/** { body, type } for a Finnhub logo URL, fetched once and then served from memory. */
export const getLogo = async (raw) => {
    const href = parseLogoUrl(raw);

    const hit = cache.get(href);
    if (hit) return hit;
    if (inflight.has(href)) return inflight.get(href);

    const p = download(href)
        .then((logo) => {
            cache.set(href, logo);
            if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
            return logo;
        })
        .finally(() => inflight.delete(href));

    inflight.set(href, p);
    return p;
};
