export interface SendReportMailPayload {
  to: string;
  subject: string;
  html: string;
}

export const sendReportMail = async (payload: SendReportMailPayload) => {
  const response = await fetch('/api/report/send', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data?.error || `邮件发送失败 (${response.status})`);
  }
  return data;
};
