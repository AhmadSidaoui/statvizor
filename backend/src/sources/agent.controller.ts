import { Body, Controller, Get, Headers, Param, Post } from '@nestjs/common';
import { SourcesService } from './sources.service';
import { AgentResultDto } from './dto/agent-result.dto';

// No JwtAuthGuard here — a local agent process has no user session, only the
// per-connection bearer token issued when that connection became agent-managed
// (see ConnectionsService.findByAgentToken, which 404s on an invalid token).
@Controller('agent')
export class AgentController {
  constructor(private readonly sourcesService: SourcesService) {}

  @Get('next-job')
  getNextJob(@Headers('x-agent-token') token: string) {
    return this.sourcesService.getNextAgentJob(token);
  }

  @Post('jobs/:sourceId/result')
  submitResult(
    @Headers('x-agent-token') token: string,
    @Param('sourceId') sourceId: string,
    @Body() dto: AgentResultDto,
  ) {
    return this.sourcesService.submitAgentResult(token, sourceId, dto);
  }
}
