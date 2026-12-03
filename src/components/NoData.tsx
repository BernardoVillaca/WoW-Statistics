import { Card, EmptyState } from "./ui";

/** Shown until the collector has stored the first season. */
export function NoData() {
  return (
    <main className="container-page py-10">
      <Card>
        <EmptyState title="Collecting the first leaderboards">
          The collector is reading Blizzard&apos;s leaderboards for the first time. This takes a few minutes; refresh the page
          shortly.
        </EmptyState>
      </Card>
    </main>
  );
}
