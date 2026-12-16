import type { UserDto } from '@wt/shared';

export function Avatar({
  user,
  className = 'size-9',
  version = 0,
}: {
  user: Pick<UserDto, 'id' | 'displayName' | 'hasAvatar'>;
  className?: string;
  version?: number;
}) {
  if (user.hasAvatar) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={`/media/avatars/${user.id}?v=${version}`} alt="" className={`${className} rounded-full object-cover`} />;
  }
  return (
    <span aria-hidden className={`${className} grid place-items-center rounded-full bg-raised font-display font-semibold text-beam ring-1 ring-line`}>
      {user.displayName.slice(0, 1).toUpperCase()}
    </span>
  );
}
