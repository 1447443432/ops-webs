const uploadEndpoint = "https://upload.qiniup.com/";
const maxBytes = 2 * 1024 * 1024;
const imageExtension = /\.(ico|png|jpe?g|webp)$/i;

export async function uploadIconAttachment(file, context, getUploadToken, transport = fetch) {
  const extension = typeof file?.name === "string" && file.name.match(imageExtension)?.[0].toLowerCase();
  if (!extension || !file.size || file.size > maxBytes) throw new Error("invalid_icon_file");
  const responseData = await getUploadToken({ ...context, type: 0, files: [{ bucket: 4, ext: extension }] });
  const tickets = Array.isArray(responseData) ? responseData : responseData?.data;
  const ticket = Array.isArray(tickets) ? tickets[0] : null;
  if (!ticket?.uptoken || typeof ticket.key !== "string" || typeof ticket.fileName !== "string" ||
      ticket.serverName !== "https://p1.mingdaoyun.cn/" || !ticket.key.endsWith(extension) ||
      typeof ticket.url !== "string" || !ticket.url.startsWith(ticket.serverName)) throw new Error("attachment_ticket_invalid");
  const originalName = file.name.slice(0, -extension.length);
  const filePath = ticket.key.slice(0, ticket.key.lastIndexOf("/") + 1);
  const form = new FormData();
  for (const [name, value] of Object.entries({
    name: file.name, chunk: "0", chunks: "1", token: ticket.uptoken, key: ticket.key,
    "x:serverName": ticket.serverName, "x:filePath": filePath, "x:fileName": ticket.fileName,
    "x:originalFileName": originalName, "x:fileExt": extension
  })) form.append(name, value);
  form.append("file", file, file.name);
  let response;
  try {
    response = await transport(uploadEndpoint, {
      method: "POST", body: form, credentials: "omit", redirect: "error", signal: AbortSignal.timeout(30000)
    });
  } catch (_) {
    throw new Error("attachment_upload_network");
  }
  if (!response.ok) throw new Error("attachment_upload_failed:" + response.status);
  const uploaded = await response.json();
  if (uploaded.key !== ticket.key || (uploaded.fsize != null && Number(uploaded.fsize) !== file.size)) {
    throw new Error("attachment_upload_response_invalid");
  }
  return {
    attachmentData: [],
    attachments: [{
      fileID: "a_" + crypto.randomUUID().replaceAll("-", "").slice(0, 28),
      fileSize: file.size, serverName: ticket.serverName, filePath,
      fileName: ticket.fileName.slice(0, -extension.length), fileExt: extension,
      originalFileName: originalName, key: ticket.key, url: ticket.url,
      oldOriginalFileName: originalName, index: 0, isEdit: false
    }],
    knowledgeAtts: []
  };
}
