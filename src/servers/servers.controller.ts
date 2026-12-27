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
  ApiTags,
} from '@nestjs/swagger';
import { ParseIdPipe } from '../common/parse-id.pipe';
import { RedisCacheInterceptor } from '../common/redis-cache.interceptor';
import { RateLimitGuard } from '../developers/guards/rate-limit.guard';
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
  ServerMapDto,
  ServerChartResponseDto,
  ServerFiltersDto,
  ServerInsightsDto,
  ServerRankChartResponseDto,
  ServerUptimeChartResponseDto,
  SiteServerDetailDto,
  SiteServersListResponseDto,
} from './dto/server-response.dto';

@ApiTags('Servers')
@UseGuards(RateLimitGuard)
@UseInterceptors(RedisCacheInterceptor)
@Controller('servers')
export class ServersController {
  constructor(private readonly serversService: ServersService) {}

  @Get()
  @ApiOperation({ summary: 'Get paginated list of servers' })
  @ApiOkResponse({ type: SiteServersListResponseDto })
  findAll(
    @Query() query: QueryServersDto,
  ): Promise<SiteServersListResponseDto> {
    return this.serversService.findAll(query);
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
  @ApiOperation({ summary: 'Get server by id' })
  @ApiOkResponse({ type: SiteServerDetailDto })
  findOne(@Param('id', ParseIdPipe) id: number): Promise<SiteServerDetailDto> {
    return this.serversService.findOne(id);
  }

  @Get(':id/insights')
  @ApiOperation({
    summary: 'Get activity by weekday and hour, averages, record and game tags',
  })
  @ApiOkResponse({ type: ServerInsightsDto })
  @ApiNotFoundResponse({ description: 'Server not found' })
  findInsights(
    @Param('id', ParseIdPipe) id: number,
  ): Promise<ServerInsightsDto> {
    return this.serversService.findInsights(id);
  }

  @Get(':id/chart')
  @ApiOperation({ summary: 'Get online chart for a server' })
  @ApiOkResponse({ type: ServerChartResponseDto })
  findChart(
    @Param('id', ParseIdPipe) id: number,
    @Query() query: ServerChartQueryDto,
  ): Promise<ServerChartResponseDto> {
    return this.serversService.findChart(id, query);
  }

  @Get(':id/rank-chart')
  @ApiOperation({ summary: 'Get rank history chart for a server' })
  @ApiOkResponse({ type: ServerRankChartResponseDto })
  findRankChart(
    @Param('id', ParseIdPipe) id: number,
    @Query() query: ServerRankHistoryQueryDto,
  ): Promise<ServerRankChartResponseDto> {
    return this.serversService.findRankChart(id, query);
  }

  @Get(':id/uptime-chart')
  @ApiOperation({ summary: 'Get uptime/downtime chart for a server' })
  @ApiOkResponse({ type: ServerUptimeChartResponseDto })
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
