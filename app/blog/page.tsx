"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import Navbar from "../../components/Navbar";
import Footer from "../../components/Footer";
import {
  BlogPostRecord,
  fetchApprovedBlogs,
  fetchBlogById,
} from "../../lib/priority3Api";
import { resolveProductImageUrl } from "../../lib/productsApi";

export default function BlogGuidesPage() {
  const [posts, setPosts] = useState<BlogPostRecord[]>([]);
  const [selectedPost, setSelectedPost] = useState<BlogPostRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const list = await fetchApprovedBlogs();
        if (active) setPosts(list);
      } catch (err: unknown) {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load blog posts"
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedPost) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setSelectedPost(null);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedPost]);

  async function handleReadPost(post: BlogPostRecord) {
    setSelectedPost(post);
    try {
      const full = await fetchBlogById(post.id);
      if (full) setSelectedPost(full);
    } catch {
      // fall back to summary post already set
    }
  }

  return (
    <div className="min-h-screen bg-white text-neutral-950 flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 pt-8 sm:pt-10 pb-20 space-y-8">
        {/* Editorial Page Header */}
        <div className="pb-6 border-b border-neutral-200 flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#C81E2B]">
              Editorial Journal
            </p>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-neutral-950">
              KilaKitu Shopping Guides &amp; Blog
            </h1>
            <p className="text-xs text-neutral-500">
              Buying advice, hardware comparisons, warranty tips, and tech
              care guides from the KilaKitu editorial team.
            </p>
          </div>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 hover:border-neutral-950 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-900 transition-colors"
          >
            <span>← Back to Catalog</span>
          </Link>
        </div>

        {error && (
          <div
            role="alert"
            className="border-l-2 border-[#C81E2B] bg-neutral-50 px-4 py-3 text-xs text-[#C81E2B] font-medium"
          >
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-neutral-200 p-4 space-y-3 animate-pulse"
              >
                <div className="aspect-[16/9] bg-[#F7F7F7] rounded-lg" />
                <div className="h-3 w-1/3 bg-neutral-100 rounded" />
                <div className="h-4 w-4/5 bg-neutral-100 rounded" />
                <div className="h-3 w-full bg-neutral-100 rounded" />
              </div>
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className="rounded-xl bg-white border border-neutral-200 p-12 text-center space-y-2">
            <p className="text-sm font-semibold text-neutral-950">
              No published guides yet
            </p>
            <p className="text-xs text-neutral-500">
              Check back soon for new buying guides and hardware spotlights.
            </p>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {posts.map((post) => {
              const title =
                post.title || post.heading || `Article #${post.id}`;
              const excerpt = post.summary || post.content || post.body || "";
              const img = resolveProductImageUrl(post.coverimage || post.image);

              return (
                <article
                  key={post.id}
                  className="group rounded-xl bg-white border border-neutral-200 hover:border-neutral-400 transition-colors p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    {img && (
                      <div className="aspect-[16/9] w-full rounded-lg bg-[#F7F7F7] border border-neutral-200/70 overflow-hidden">
                        <img
                          src={img}
                          alt={title}
                          loading="lazy"
                          decoding="async"
                          onError={(e) => {
                            e.currentTarget.style.display = "none";
                          }}
                          className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                        />
                      </div>
                    )}
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#D4A024]">
                      {post.category || "Guide"}
                      {post.datecreated || post.createdAt ? (
                        <span className="text-neutral-400 font-normal normal-case tracking-normal ml-1.5 tabular-nums">
                          · {post.datecreated || post.createdAt}
                        </span>
                      ) : null}
                    </p>
                    <h2 className="text-base font-semibold tracking-tight text-neutral-950 group-hover:text-[#C81E2B] transition-colors leading-snug">
                      {title}
                    </h2>
                    <p className="text-xs text-neutral-600 leading-relaxed line-clamp-3">
                      {excerpt}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleReadPost(post)}
                    className="w-full py-2 px-3 rounded-md border border-neutral-200 hover:border-[#C81E2B] hover:bg-[#C81E2B] hover:text-white text-neutral-950 text-xs font-semibold tracking-wide transition-colors cursor-pointer"
                  >
                    Read Guide
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </main>

      <Footer />

      {/* Editorial Article Reading Modal */}
      {selectedPost && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            selectedPost.title ||
            selectedPost.heading ||
            `Article #${selectedPost.id}`
          }
          onClick={() => setSelectedPost(null)}
          className="fixed inset-0 z-50 bg-neutral-950/50 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto"
        >
          <article
            onClick={(e) => e.stopPropagation()}
            className="animate-sheet-up w-full max-w-2xl rounded-xl bg-white border border-neutral-200 shadow-2xl overflow-hidden my-8 max-h-[86vh] flex flex-col"
          >
            <div className="px-6 py-5 border-b border-neutral-100 flex items-start justify-between gap-4 shrink-0">
              <div className="space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#C81E2B]">
                  {selectedPost.category || "Shopping Guide"}
                  {selectedPost.author ? (
                    <span className="text-neutral-400 font-medium normal-case tracking-normal ml-1.5">
                      · By {selectedPost.author}
                    </span>
                  ) : null}
                </p>
                <h2 className="text-xl font-semibold tracking-tight text-neutral-950 leading-snug">
                  {selectedPost.title ||
                    selectedPost.heading ||
                    `Article #${selectedPost.id}`}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPost(null)}
                aria-label="Close article"
                className="p-1.5 -mr-1.5 rounded-full text-neutral-400 hover:text-neutral-950 hover:bg-neutral-100 transition-colors cursor-pointer shrink-0"
              >
                <svg
                  className="h-4 w-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              {resolveProductImageUrl(
                selectedPost.coverimage || selectedPost.image
              ) && (
                <div className="aspect-[16/9] w-full rounded-lg bg-[#F7F7F7] border border-neutral-200/70 overflow-hidden">
                  <img
                    src={
                      resolveProductImageUrl(
                        selectedPost.coverimage || selectedPost.image
                      ) || ""
                    }
                    alt={
                      selectedPost.title ||
                      selectedPost.heading ||
                      `Article #${selectedPost.id}`
                    }
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                    }}
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              <div className="text-sm text-neutral-700 leading-7 whitespace-pre-line">
                {selectedPost.content ||
                  selectedPost.body ||
                  selectedPost.summary ||
                  "No content available."}
              </div>
            </div>
          </article>
        </div>
      )}
    </div>
  );
}
