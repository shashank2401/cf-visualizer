export function Privacy() {
  return (
    <main className="mx-auto max-w-2xl space-y-8 px-6 py-12 text-[15px] leading-7 text-fg-secondary [&_section]:border-t [&_section]:border-border [&_section]:pt-5 [&_h2]:mb-2 [&_h2]:text-fg">
      <a href="/" className="text-accent underline">
        ← CF Intelligence
      </a>
      <h1 className="text-3xl font-semibold">Privacy and data controls</h1>
      <section>
        <h2 className="text-lg font-semibold">Public profiles</h2>
        Searching sends a handle to our server and can request public Codeforces
        profile, submission, contest and rating data. We keep these records to
        serve analytics and peer summaries to anyone. A handle does not
        establish ownership. We use a shortened hash of the requesting IP
        address to limit queued work.
      </section>
      <section>
        <h2 className="text-lg font-semibold">Using this browser</h2>
        Guest notes, saved problems and sessions stay in this browser unless you
        import them. The guest training handle, recent searches and display
        settings can also remain here. Anyone using this browser profile may see
        local data. Clear site data to remove it. Practice requests send
        settings, assignment and completion identifiers and feedback summaries
        to rank problems.
      </section>
      <section>
        <h2 className="text-lg font-semibold">Optional sign-in</h2>
        When available, GitHub or Google confirms your identity. We store the
        provider and its stable account identifier. We discard provider tokens
        after sign-in. We use temporary sign-in cookies and a session cookie
        lasting up to 14 days. Signed-in preferences, the confirmed training
        handle, sessions, reviews and notes are stored in our database. Import
        leaves your guest copy in place.
      </section>
      <section>
        <h2 className="text-lg font-semibold">
          Export, retention and deletion
        </h2>
        Open Account to export settings and training data, sign out everywhere
        or delete your account. Deletion removes your private records and
        sessions from the active database. Public records, local copies and
        backups may remain. We have no automatic expiry for public profiles or
        accounts. Hosting and database providers process requests and may retain
        operational logs. Avoid sensitive notes.
      </section>
      <p>
        For general questions use the{" "}
        <a
          className="underline"
          href="https://github.com/shashank2401/cf-visualizer"
        >
          project repository
        </a>
        . Never post private details, exports or credentials publicly.
      </p>
    </main>
  );
}
