/* EducMind · js/db/14-class-sharing.js
   Tiện ích đồng bộ tệp tài nguyên dùng chung giữa lớp nguồn và lớp đích.
   Chỉ sao chép/xóa tệp vật lý; cấu trúc chia sẻ và quyền truy cập do máy chủ quản lý. */

async function dbSharedResourceFiles(sourceClassId) {
  try { return await dbCall(EducMindDB.listClassContentShareFiles(sourceClassId)); }
  catch (error) {
    const raw = String(error.raw && error.raw.message || error.message || '');
    if (/list_class_content_share_files|schema cache|does not exist/i.test(raw)) return [];
    throw error;
  }
}

async function dbSyncSharedResourceFiles(sourceClassId, filter = null) {
  const allFiles = await dbSharedResourceFiles(sourceClassId);
  const files = allFiles.filter((file) => {
    if (!filter) return true;
    if (filter.shareId && file.share_id !== filter.shareId) return false;
    if (filter.itemType === 'RESOURCE') return file.item_type === 'RESOURCE' && file.item_id === filter.itemId;
    if (filter.itemType === 'LESSON') return file.parent_type === 'LESSON' && file.parent_id === filter.itemId;
    if (filter.itemType === 'QUESTION') return file.item_type === 'QUESTION_MEDIA' && file.item_id === filter.itemId;
    if (filter.itemType === 'ASSIGNMENT') return (file.related_assignment_ids || []).includes(filter.itemId);
    return false;
  });
  for (const file of files) {
    if (!file.source_path || !file.target_path) continue;
    await dbCall(EducMindDB.removeResourceFile(file.target_path));
    await dbCall(EducMindDB.copyResourceFile(file.source_path, file.target_path));
  }
}

async function dbRemoveSharedResourceFiles(sourceClassId, resources) {
  const sourcePaths = new Set((resources || []).map((r) => r.storage_path).filter(Boolean));
  if (!sourcePaths.size) return;
  const files = await dbSharedResourceFiles(sourceClassId);
  for (const file of files) {
    if (sourcePaths.has(file.source_path) && file.target_path) {
      await dbCall(EducMindDB.removeResourceFile(file.target_path));
    }
  }
}

async function dbPruneUnusedSharedQuestionMedia(sourceClassId, previousFiles) {
  const mediaFiles = (previousFiles || []).filter((file) => file.item_type === 'QUESTION_MEDIA' && file.target_path);
  if (!mediaFiles.length) return;
  const currentFiles = await dbSharedResourceFiles(sourceClassId);
  const currentPaths = new Set(currentFiles.map((file) => file.target_path));
  for (const targetPath of new Set(mediaFiles.map((file) => file.target_path))) {
    if (!currentPaths.has(targetPath)) await dbCall(EducMindDB.removeResourceFile(targetPath));
  }
}
