const characters = 8

// Drawn characters handed out by seat order. They stand in for a person and say nothing about them.
export function avatarSource(seat: number): string {
  return `/people/${(Math.max(0, seat) % characters) + 1}.svg`
}

export function Avatar({ seat }: { seat: number }) {
  return <img className="avatar" src={avatarSource(seat)} alt="" width={44} height={44} />
}
