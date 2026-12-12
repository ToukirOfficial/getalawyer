/** While the search runs: the shape of the page, with a shimmer. */
export default function FindLoading() {
  return (
    <div className="grid gap-10 pt-10 pb-8 sm:pt-14" aria-busy aria-label="Loading lawyers">
      <div className="grid gap-5">
        <div className="shimmer h-4 w-32 rounded-full" />
        <div className="shimmer h-16 w-full max-w-md rounded-2xl" />
        <div className="shimmer h-6 w-full max-w-2xl rounded-full" />
        <div className="shimmer mt-2 h-[4.5rem] w-full max-w-4xl rounded-full" />
      </div>
      <div className="grid items-start gap-6 lg:grid-cols-[17rem_1fr] lg:gap-8">
        <div className="shimmer h-80 rounded-3xl" />
        <ul className="grid gap-4">
          {[0, 1, 2].map((i) => (
            <li key={i} className="card-premium grid gap-4 p-4 sm:grid-cols-[9.5rem_1fr_auto]">
              <div className="shimmer aspect-[4/3] rounded-2xl sm:aspect-[4/5]" />
              <div className="grid content-start gap-3 py-1">
                <div className="shimmer h-6 w-2/3 rounded-full" />
                <div className="shimmer h-5 w-1/2 rounded-full" />
                <div className="flex gap-2">
                  {[0, 1, 2, 3].map((j) => (
                    <div key={j} className="shimmer h-10 w-16 rounded-full" />
                  ))}
                </div>
              </div>
              <div className="grid content-between justify-items-end gap-3">
                <div className="shimmer h-12 w-24 rounded-xl" />
                <div className="shimmer h-11 w-32 rounded-full" />
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
