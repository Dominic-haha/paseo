import { expect, test, vi } from "vitest";
import { TIMELINE_FETCH_PAGE_SIZE } from "./timeline-fetch-policy";
import {
  planTimelineResumeFetch,
  planTimelineOlderFetch,
  planTimelineTailFetch,
} from "./timeline-sync-plan";

vi.mock("@/constants/platform", () => ({ isNative: true }));

test("mobile opens an uncached chat with a smaller tail and keeps full history pages", () => {
  const tail = planTimelineResumeFetch(null);
  expect(tail).toEqual({ ...planTimelineTailFetch(), limit: 16, wholeTurns: true });
  expect(tail.limit).toBeLessThan(TIMELINE_FETCH_PAGE_SIZE);
  const cursor = { epoch: "one", seq: 80 };
  expect(planTimelineOlderFetch(cursor)).toMatchObject({
    direction: "before",
    cursor,
    limit: TIMELINE_FETCH_PAGE_SIZE,
  });
  expect(planTimelineResumeFetch({ epoch: "one", endSeq: 80 })).toMatchObject({
    direction: "after",
    cursor,
    limit: TIMELINE_FETCH_PAGE_SIZE,
  });
});
