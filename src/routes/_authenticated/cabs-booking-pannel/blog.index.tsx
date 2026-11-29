import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { Pager, useDebounced, usePageState } from "@/components/admin/Pager";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { keepPreviousData } from "@tanstack/react-query";
import { useState } from "react";
import { PageHeader, StatusBadge } from "@/components/admin/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { Plus, Edit, Trash2, ExternalLink, Tag, Folder, User } from "lucide-react";
import { listAdminPosts, deletePost } from "@/lib/blog-admin.functions";

export const Route = createFileRoute("/_authenticated/cabs-booking-pannel/blog/")({
  head: () => ({
    meta: [
      { title: "Blog — Cabslink Admin" },
      { name: "description", content: "Cabslink staff console: blog." },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: AdminBlogList,
});

function AdminBlogList() {
  const qc = useQueryClient();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const term = useDebounced(search);
  const paging = usePageState(term);
  const limit = paging.pageSize;
  const offset = (paging.page - 1) * limit;
  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ["admin", "blog", "posts", term, offset, limit],
    queryFn: () => listAdminPosts({ data: { search: term, offset, limit } }),
    placeholderData: keepPreviousData,
  });

  const del = useMutation({
    mutationFn: (id: string) => deletePost({ data: { id } }),
    onSuccess: () => { toast.success("Post deleted"); qc.invalidateQueries({ queryKey: ["admin", "blog"] }); },
    onError: (e: any) => toast.error(e.message ?? "Failed to delete"),
  });

  const filtered = data?.items ?? [];

  return (
    <div>
      <PageHeader title="Content Hub" description="Manage blog posts, categories, tags and authors.">
        <Link to="/cabs-booking-pannel/blog/categories"><Button variant="outline" size="sm"><Folder className="size-4 mr-1.5" />Categories</Button></Link>
        <Link to="/cabs-booking-pannel/blog/tags"><Button variant="outline" size="sm"><Tag className="size-4 mr-1.5" />Tags</Button></Link>
        <Link to="/cabs-booking-pannel/blog/authors"><Button variant="outline" size="sm"><User className="size-4 mr-1.5" />Authors</Button></Link>
        <Button size="sm" onClick={() => router.navigate({ to: "/cabs-booking-pannel/blog/$id", params: { id: "new" } })}>
          <Plus className="size-4 mr-1.5" />New post
        </Button>
      </PageHeader>

      <div className="mb-4 max-w-sm">
        <Input placeholder="Search title or slug…" value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      {error ? <div role="alert">{error.message}</div> : isLoading ? (
        <div className="text-sm text-muted-foreground">Loading…</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-10 text-center text-sm text-muted-foreground">
          No posts yet. Click <strong>New post</strong> to start writing.
        </div>
      ) : (
        <div className="admin-card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-muted/40 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left">Title</th>
                <th className="px-3 py-2 text-left">Category</th>
                <th className="px-3 py-2 text-left">Author</th>
                <th className="px-3 py-2 text-left">Status</th>
                <th className="px-3 py-2 text-left">Updated</th>
                <th className="px-3 py-2 text-right w-32">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="px-3 py-2">
                    <div className="font-medium">{r.title}</div>
                    <div className="text-xs text-muted-foreground">/blog/{r.slug}</div>
                  </td>
                  <td className="px-3 py-2">{r.category?.name ?? "—"}</td>
                  <td className="px-3 py-2">{r.author?.name ?? "—"}</td>
                  <td className="px-3 py-2"><StatusBadge status={r.status} /></td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">{new Date(r.updated_at).toLocaleDateString("en-GB", { timeZone: "Europe/London" })}</td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    {r.status === "published" && (
                      <a href={`/blog/${r.slug}`} target="_blank" rel="noreferrer">
                        <Button variant="ghost" size="icon" aria-label="View"><ExternalLink className="size-4" /></Button>
                      </a>
                    )}
                    <Link to="/cabs-booking-pannel/blog/$id" params={{ id: r.id }}>
                      <Button variant="ghost" size="icon" aria-label="Edit"><Edit className="size-4" /></Button>
                    </Link>
                    <Button variant="ghost" size="icon" aria-label="Delete"
                      onClick={() => { if (confirm(`Delete "${r.title}"?`)) del.mutate(r.id); }}>
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager className="mt-4" page={paging.page} pageSize={paging.pageSize} total={data?.total ?? 0} noun="posts" loading={isFetching}
        onPageChange={paging.setPage} onPageSizeChange={paging.setPageSize} />
    </div>
  );
}
