/** Shown instead of the closet when another site has StylerBox inside its own page. */
export function FramedNotice() {
  return (
    <div className="empty-state" role="alert">
      <h2>Open StylerBox on its own</h2>
      <p>To keep your closet safe, StylerBox doesn't open inside another website.</p>
      <a className="btn btn-primary" href={window.location.href.split('#')[0]} target="_blank" rel="noreferrer">
        Open StylerBox
      </a>
    </div>
  );
}
