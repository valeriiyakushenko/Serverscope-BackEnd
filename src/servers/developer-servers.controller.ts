import {
  Controller,
  Get,
  Param,
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiSecurity,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ApiKeyGuard } from '../developers/guards/api-key.guard';
import { RateLimitGuard } from '../developers/guards/rate-limit.guard';
import { ParseIdPipe } from '../common/parse-id.pipe';
import { RedisCacheInterceptor } from '../common/redis-cache.interceptor';
import { FlagsResponseDto, ForecastResponseDto } from '../series/series.dto';
import { ServersService } from './servers.service';
import {
  QueryServersDto,
  QueryServersFiltersDto,
  QueryServersMapsDto,
  ServerChartQueryDto,
  ServerHistoryQueryDto,
  ServerRankHistoryQueryDto,
} from './dto/query-servers.dto';
import {
  ServerChartResponseDto,
  ServerFiltersDto,
  ServerDetailDto,
  ServerMapDto,
  ServerRankChartResponseDto,
  ServersListResponseDto,
  ServerUptimeChartResponseDto,
} from './dto/server-response.dto';

// notCounted is a field of the website only; JSON leaves an undefined one out
const withoutNotCounted = <T extends object>(server: T) => ({
  ...server,
  notCounted: undefined,
});

@ApiTags('v1/servers')
@ApiSecurity('X-API-Key')
@ApiUnauthorizedResponse({
  description: 'Missing, invalid, or revoked API key',
})
@ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
@UseGuards(ApiKeyGuard, RateLimitGuard)
@UseInterceptors(RedisCacheInterceptor)
@Controller({ path: 'servers', version: '1' })
export class DeveloperServersController {
  constructor(private readonly serversService: ServersService) {}

  @Get()
  @ApiOperation({ summary: 'Get paginated list of game servers' })
  @ApiOkResponse({ type: ServersListResponseDto })
  async findAll(
    @Query() query: QueryServersDto,
  ): Promise<ServersListResponseDto> {
    const list = await this.serversService.findAll(query);
    return { ...list, data: list.data.map(withoutNotCounted) };
  }

  @Get('maps')
  @ApiOperation({ summary: 'Get unique maps list for a game' })
  @ApiOkResponse({ type: [ServerMapDto] })
  findMaps(@Query() query: QueryServersMapsDto): Promise<ServerMapDto[]> {
    return this.serversService.findMaps(query);
  }

  // before :id
  @Get('filters')
  @ApiOperation({
    summary: 'Get region, map and game option filters of a game',
  })
  @ApiOkResponse({ type: ServerFiltersDto })
  findFilters(
    @Query() query: QueryServersFiltersDto,
  ): Promise<ServerFiltersDto> {
    return this.serversService.findFilters(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get server details by ID' })
  @ApiOkResponse({ type: ServerDetailDto })
  @ApiNotFoundResponse({ description: 'Server not found' })
  async findOne(
    @Param('id', ParseIdPipe) id: number,
  ): Promise<ServerDetailDto> {
    return withoutNotCounted(await this.serversService.findOne(id));
  }

  @Get(':id/chart')
  @ApiOperation({ summary: 'Get online players history chart for a server' })
  @ApiOkResponse({ type: ServerChartResponseDto })
  @ApiNotFoundResponse({ description: 'Server not found' })
  findChart(
    @Param('id', ParseIdPipe) id: number,
    @Query() query: ServerChartQueryDto,
  ): Promise<ServerChartResponseDto> {
    return this.serversService.findChart(id, query);
  }

  @Get(':id/rank-chart')
  @ApiOperation({ summary: 'Get rank history chart for a server' })
  @ApiOkResponse({ type: ServerRankChartResponseDto })
  @ApiNotFoundResponse({ description: 'Server not found' })
  findRankChart(
    @Param('id', ParseIdPipe) id: number,
    @Query() query: ServerRankHistoryQueryDto,
  ): Promise<ServerRankChartResponseDto> {
    return this.serversService.findRankChart(id, query);
  }

  @Get(':id/uptime-chart')
  @ApiOperation({ summary: 'Get uptime/downtime history chart for a server' })
  @ApiOkResponse({ type: ServerUptimeChartResponseDto })
  @ApiNotFoundResponse({ description: 'Server not found' })
  findUptimeChart(
    @Param('id', ParseIdPipe) id: number,
    @Query() query: ServerHistoryQueryDto,
  ): Promise<ServerUptimeChartResponseDto> {
    return this.serversService.findUptimeChart(id, query);
  }

  @Get(':id/forecast')
  @ApiOperation({
    summary:
      'Get the 24-hour online forecast of a server (top 100 of each game)',
  })
  @ApiOkResponse({ type: ForecastResponseDto })
  @ApiNotFoundResponse({ description: 'Server not found' })
  findForecast(
    @Param('id', ParseIdPipe) id: number,
  ): Promise<ForecastResponseDto> {
    return this.serversService.findForecast(id);
  }

  @Get(':id/flags')
  @ApiOperation({
    summary: 'Get anomaly flags of a server for the last 7 checked days',
  })
  @ApiOkResponse({ type: FlagsResponseDto })
  @ApiNotFoundResponse({ description: 'Server not found' })
  findFlags(@Param('id', ParseIdPipe) id: number): Promise<FlagsResponseDto> {
    return this.serversService.findFlags(id);
  }
}
