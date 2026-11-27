import { MovieDetailView } from "@/components/movie-detail";
import { SiteHeader } from "@/components/site-header";

export default async function MoviePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: rawId } = await params;
  const id = Number.parseInt(rawId, 10);
  const movieId = Number.isFinite(id) && id > 0 ? id : 0;

  return (
    <>
      <SiteHeader active="library" />
      <main className="relative z-10 flex-1">
        {movieId ? (
          <MovieDetailView movieId={movieId} />
        ) : (
          <p className="px-5 py-16 text-destructive sm:px-8">Invalid movie id.</p>
        )}
      </main>
    </>
  );
}
