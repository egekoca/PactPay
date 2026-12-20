// The published @stellar/varial-sdk 7.0.0 declarations reference an internal path alias that is
// not shipped. Declaring the one referenced type keeps strict checking on without skipLibCheck.
declare module '@shared/api/types' {
  export type FreighterApiError = {
    code?: number
    message: string
    ext?: readonly string[]
  }
}
