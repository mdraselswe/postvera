export default function Page() {
  return (
    <main className="mx-auto grid max-w-3xl gap-4 px-4 py-12">
      <h1 className="font-heading text-3xl font-bold">Data deletion</h1>
      <p>
        Disconnecting a social account deletes its stored access token immediately and pauses scheduled posts
        for that account.
      </p>
      <p>
        To delete a workspace or organization, export your data first, then contact the workspace owner or
        Postvera support. Meta data-deletion requests are acknowledged through the callback endpoint with a
        confirmation code.
      </p>
    </main>
  );
}
