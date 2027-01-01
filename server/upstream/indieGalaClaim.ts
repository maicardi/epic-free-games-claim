type ClaimOutcome='claimed'|'already-claimed'|'signed-out'|'unauthorized'|'failed';
export async function claimFreebie(
    productId: string,
    slug: string,
    csrfToken: string,
    fetchImpl: typeof fetch = fetch
): Promise<ClaimOutcome> {
  const url = `https://freebies.indiegala.com/developers/ajax/add-to-library/${productId}/${slug}/freebies`;

  try {
    const response = await fetchImpl(url, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "X-CSRFToken": csrfToken,
        "X-CSRF-Token": csrfToken,
        "X-Requested-With": "XMLHttpRequest",
      },
    });

    if (response.status === 401 || response.status === 403) return "unauthorized";
    if (!response.ok) return "failed";

    const body = (await response.json().catch(() => null)) as { status?: string } | null;
    if (body?.status === "ok") return "claimed";
    if (body?.status === "added") return "already-claimed";
    if (body?.status === "login") return "signed-out";

    
    return "failed";
  } catch (error: unknown) {
    
    return "failed";
  }
}

