import { ButtonLink, Card, EmptyState } from "@/components/ui";

export default function NotFound() {
  return (
    <main className="container-page py-10">
      <Card>
        <EmptyState title="Nothing here">
          <p>That page or player isn&apos;t something we track. Players only appear once they reach a leaderboard.</p>
          <div className="mt-4 flex justify-center gap-2">
            <ButtonLink href="/" variant="primary">
              Leaderboards
            </ButtonLink>
            <ButtonLink href="/search">Search players</ButtonLink>
          </div>
        </EmptyState>
      </Card>
    </main>
  );
}
