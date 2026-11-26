import { useState } from 'react';
import { ArrowUpRight, FolderKanban, MapPin, User } from 'lucide-react';
import { Link } from '../lib/router';
import {
  DEFAULT_TIPSTARS_CATEGORIES,
  type CreatorProfile,
  type ProjectRecord,
} from '../types/tipstars';

function getCategoryName(categoryId: string): string {
  return (
    DEFAULT_TIPSTARS_CATEGORIES.find((c) => c.id === categoryId || c.slug === categoryId)?.name ||
    categoryId
  );
}

export function CreatorCard({ creator }: { creator: CreatorProfile }) {
  const [imgError, setImgError] = useState(false);

  return (
    <Link
      to={`/@${creator.username}`}
      className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 transition-colors hover:border-slate-300 hover:bg-slate-50/50"
    >
      <div>
        <div className="flex items-start gap-4">
          {creator.avatarUrl && !imgError ? (
            <img
              src={creator.avatarUrl}
              alt={`${creator.displayName} profile photograph`}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="h-14 w-14 shrink-0 rounded-xl border border-slate-200 object-cover"
            />
          ) : (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-[#0B1D33]">
              <User className="h-6 w-6" aria-hidden="true" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-base font-semibold text-[#0B1D33] group-hover:text-[#3E8B09] transition-colors">
              {creator.displayName}
            </h3>
            <p className="truncate font-mono text-xs text-slate-500">@{creator.username}</p>
          </div>
        </div>

        <p className="mt-4 line-clamp-3 text-sm leading-relaxed text-slate-600">{creator.bio}</p>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 text-xs text-slate-500">
        <div className="flex flex-wrap items-center gap-2">
          <span>{getCategoryName(creator.category)}</span>
          {creator.location && (
            <>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                {creator.location}
              </span>
            </>
          )}
        </div>
        <span className="inline-flex items-center gap-1 font-medium text-[#0B1D33]">
          View profile
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </div>
    </Link>
  );
}

export function ProjectCard({
  project,
  creator,
}: {
  project: ProjectRecord;
  creator: CreatorProfile | null;
}) {
  const [imgError, setImgError] = useState(false);
  const coverImage = project.images[0];

  return (
    <Link
      to={`/project/${project.slug}`}
      className="group flex flex-col justify-between overflow-hidden rounded-xl border border-slate-200 bg-white transition-colors hover:border-slate-300 hover:bg-slate-50/50"
    >
      <div>
        {coverImage && !imgError ? (
          <div className="aspect-[16/9] w-full overflow-hidden border-b border-slate-200 bg-slate-100">
            <img
              src={coverImage}
              alt={`${project.title} preview`}
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
            />
          </div>
        ) : (
          <div className="flex aspect-[16/9] w-full items-center justify-center border-b border-slate-200 bg-slate-50 text-slate-400">
            <div className="flex flex-col items-center gap-2 px-4 text-center">
              <FolderKanban className="h-7 w-7 text-slate-400" aria-hidden="true" />
              <span className="text-xs font-medium text-slate-500">
                {getCategoryName(project.category)}
              </span>
            </div>
          </div>
        )}

        <div className="p-6 pb-4">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>{getCategoryName(project.category)}</span>
            <span aria-hidden="true">·</span>
            <span>@{project.creatorUsername}</span>
          </div>
          <h3 className="mt-2 text-lg font-semibold text-[#0B1D33] group-hover:text-[#3E8B09] transition-colors">
            {project.title}
          </h3>
          <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-slate-600">
            {project.summary || project.description}
          </p>
        </div>
      </div>

      <div className="mx-6 mb-6 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-500">
        <span>{creator ? creator.displayName : `@${project.creatorUsername}`}</span>
        <span className="inline-flex items-center gap-1 font-medium text-[#0B1D33]">
          View build
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
      </div>
    </Link>
  );
}
