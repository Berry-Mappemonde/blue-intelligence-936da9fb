// Runs the first-order screening curve off the main thread; fetches the real assets itself.
import { fetchGrids } from "../../lib/tsunami-assets";
import { screeningHazard, type ScreeningInput } from "../../lib/tsunami-physics";

type Request = Omit<ScreeningInput, "slab2" | "etopo">;
const ctx = self as unknown as {
  onmessage: ((event: MessageEvent<Request>) => void) | null;
  postMessage: (message: unknown) => void;
};
ctx.onmessage = (event) => {
  fetchGrids((url, init) => fetch(url, init))
    .then(({ slab2, etopo }) =>
      ctx.postMessage({ ok: true, result: screeningHazard({ ...event.data, slab2, etopo }) }),
    )
    .catch((error: unknown) =>
      ctx.postMessage({
        ok: false,
        error: error instanceof Error ? error.message : "COMPUTE_FAILED",
      }),
    );
};
