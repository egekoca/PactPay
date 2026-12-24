export function Failure({ message }: { message: string }) {
  if (!message) return null
  return (
    <p className="status" data-kind="failed" role="alert">
      {message}
    </p>
  )
}
