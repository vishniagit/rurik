/** Read model. No chat, source IDs, users' personal tasks or raw project permissions. */
export type ReviewData = {
  ownerName: string;
  viewerName: string;
  projects: Array<{
    id: string;
    name: string;
    goal: string;
    archived: boolean;
    records: Array<{
      id: string;
      kind: string;
      title: string;
      body: string;
      folder: string;
      createdAt: string;
      file: boolean;
    }>;
    tasks: Array<{ id: string; title: string; date: string; time: string; status: string }>;
  }>;
};

export type ReviewSettings = {
  role: "owner" | "viewer" | "other" | "none";
  ownerName?: string;
  viewerName?: string;
  viewerId?: string;
};
