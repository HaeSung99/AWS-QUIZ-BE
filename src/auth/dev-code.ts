/** SMTP 실패 시 NODE_ENV가 development일 때만 인증코드를 응답에 넣는다. */
export function exposeDevCode(nodeEnv: string, emailSent: boolean): boolean {
  return nodeEnv === 'development' && !emailSent;
}
