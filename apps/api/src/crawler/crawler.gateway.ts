import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  MessageBody,
  ConnectedSocket,
} from "@nestjs/websockets";
import { Logger } from "@nestjs/common";
import { GitHubAuthService } from "../auth/github-auth.service";
import { ProjectAccessService } from "../auth/project-access.service";
import { Server, Socket } from "socket.io";

export interface WsCrawlProgressPayload {
  jobId: string;
  projectId: string;
  status: string;
  pagesCrawled: number;
  pagesDiscovered: number;
  pagesSkipped?: number;
  currentUrl?: string;
  currentStage?: string;
  extractionStatus?: string;
  thumbnailUrl?: string | null;
  pageTitle?: string;
  elementsCount?: number;
  message?: string;
  percentComplete: number;
  timestamp: string;
}

@WebSocketGateway({
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
})
export class CrawlerGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(CrawlerGateway.name);

  constructor(private readonly auth: GitHubAuthService, private readonly access: ProjectAccessService) {}

  afterInit(server: Server) {
    server.use(async (client, next) => {
      try {
        const token = client.handshake.auth?.token;
        if (typeof token !== "string") throw new Error("Missing token");
        const payload = await this.auth.verifyToken(token);
        if (payload.purpose !== "crawl_socket") throw new Error("Invalid token purpose");
        client.data.user = await this.auth.syncUserWithDatabase(payload.sub);
        next();
      } catch {
        next(new Error("Unauthorized"));
      }
    });
  }

  @WebSocketServer()
  server: Server;

  handleConnection(client: Socket) {
    this.logger.debug(`WebSocket client connected: ${client.id}`);
  }

  handleDisconnect(client: Socket) {
    this.logger.debug(`WebSocket client disconnected: ${client.id}`);
  }

  /** Client subscribes to all events for a project room */
  @SubscribeMessage("subscribe:project")
  async handleSubscribeProject(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { projectId: string },
  ) {
    if (data?.projectId) {
      await this.access.authorize({ params: { projectId: data.projectId } }, client.data?.user);
      const room = `project:${data.projectId}`;
      client.join(room);
      this.logger.debug(`Client ${client.id} joined room ${room}`);
      return { event: "subscribed", room };
    }
  }

  /** Client subscribes to a specific crawl job room */
  @SubscribeMessage("subscribe:crawl")
  async handleSubscribeCrawl(
    @ConnectedSocket() client: Socket,
    @MessageBody() data: { jobId: string },
  ) {
    if (data?.jobId) {
      await this.access.authorize({ params: { jobId: data.jobId } }, client.data?.user);
      const room = `crawl:${data.jobId}`;
      client.join(room);
      this.logger.debug(`Client ${client.id} joined room ${room}`);
      return { event: "subscribed", room };
    }
  }

  broadcastCrawlProgress(payload: WsCrawlProgressPayload) {
    if (!this.server) return;
    const projectRoom = `project:${payload.projectId}`;
    const jobRoom = `crawl:${payload.jobId}`;
    this.server.to(projectRoom).to(jobRoom).emit("crawl:progress", payload);
  }

  broadcastCrawlCompleted(jobId: string, projectId: string, payload: object) {
    if (!this.server) return;
    const projectRoom = `project:${projectId}`;
    const jobRoom = `crawl:${jobId}`;
    this.server.to(projectRoom).to(jobRoom).emit("crawl:completed", {
      jobId,
      projectId,
      ...payload,
      timestamp: new Date().toISOString(),
    });
  }

  broadcastCrawlFailed(jobId: string, projectId: string, error: string) {
    if (!this.server) return;
    const projectRoom = `project:${projectId}`;
    const jobRoom = `crawl:${jobId}`;
    this.server.to(projectRoom).to(jobRoom).emit("crawl:failed", {
      jobId,
      projectId,
      error,
      timestamp: new Date().toISOString(),
    });
  }
}
