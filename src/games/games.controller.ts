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
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { ParseIdPipe } from '../common/parse-id.pipe';
import { RedisCacheInterceptor } from '../common/redis-cache.interceptor';
import { RateLimitGuard } from '../developers/guards/rate-limit.guard';
import { FlagsResponseDto, ForecastResponseDto } from '../series/series.dto';
import { GamesService } from './games.service';
import {
  GameChartQueryDto,
  GameMapsQueryDto,
  GameRegionsQueryDto,
  QueryGamesDto,
} from './dto/query-games.dto';
import {
  FastGrowingGamesResponseDto,
  FastGrowingResponseDto,
  GameChartResponseDto,
  GameMapsResponseDto,
  GameRegionsResponseDto,
  GamesListResponseDto,
  GameDetailDto,
} from './dto/game-response.dto';

@ApiTags('Games')
@UseGuards(RateLimitGuard)
@UseInterceptors(RedisCacheInterceptor)
@Controller('games')
export class GamesController {
  constructor(private readonly gamesService: GamesService) {}

  @Get()
  @ApiOperation({ summary: 'Get paginated and sorted list of games' })
  @ApiOkResponse({ type: GamesListResponseDto })
  findAll(@Query() query: QueryGamesDto): Promise<GamesListResponseDto> {
    return this.gamesService.findAll(query);
  }

  // before :appid, which would take "fast-growing" for an id
  @Get('fast-growing')
  @ApiOperation({
    summary: 'Get servers of all games whose online has grown fast lately',
  })
  @ApiOkResponse({ type: FastGrowingGamesResponseDto })
  findAllFastGrowing(): Promise<FastGrowingGamesResponseDto> {
    return this.gamesService.findAllFastGrowing();
  }

  @Get(':appid')
  @ApiOperation({ summary: 'Get a single game by Steam App ID' })
  @ApiParam({ name: 'appid', description: 'Steam App ID', type: Number })
  @ApiOkResponse({ type: GameDetailDto })
  @ApiNotFoundResponse({ description: 'Game not found' })
  findOne(@Param('appid', ParseIdPipe) appid: number): Promise<GameDetailDto> {
    return this.gamesService.findOne(appid);
  }

  @Get(':appid/chart')
  @ApiOperation({ summary: 'Get hourly online history of a game' })
  @ApiOkResponse({ type: GameChartResponseDto })
  @ApiNotFoundResponse({ description: 'Game not found' })
  findChart(
    @Param('appid', ParseIdPipe) appid: number,
    @Query() query: GameChartQueryDto,
  ): Promise<GameChartResponseDto> {
    return this.gamesService.findChart(appid, query);
  }

  @Get(':appid/maps')
  @ApiOperation({ summary: 'Get the most played maps of a game' })
  @ApiOkResponse({ type: GameMapsResponseDto })
  @ApiNotFoundResponse({ description: 'Game not found' })
  findMaps(
    @Param('appid', ParseIdPipe) appid: number,
    @Query() query: GameMapsQueryDto,
  ): Promise<GameMapsResponseDto> {
    return this.gamesService.findMaps(appid, query);
  }

  @Get(':appid/regions')
  @ApiOperation({ summary: 'Get online of a game by region' })
  @ApiOkResponse({ type: GameRegionsResponseDto })
  @ApiNotFoundResponse({ description: 'Game not found' })
  findRegions(
    @Param('appid', ParseIdPipe) appid: number,
    @Query() query: GameRegionsQueryDto,
  ): Promise<GameRegionsResponseDto> {
    return this.gamesService.findRegions(appid, query);
  }

  @Get(':appid/fast-growing')
  @ApiOperation({
    summary: 'Get servers of a game whose online has grown fast lately',
  })
  @ApiOkResponse({ type: FastGrowingResponseDto })
  @ApiNotFoundResponse({ description: 'Game not found' })
  findFastGrowing(
    @Param('appid', ParseIdPipe) appid: number,
  ): Promise<FastGrowingResponseDto> {
    return this.gamesService.findFastGrowing(appid);
  }

  @Get(':appid/forecast')
  @ApiOperation({ summary: 'Get the 7-day online forecast of a game' })
  @ApiOkResponse({ type: ForecastResponseDto })
  @ApiNotFoundResponse({ description: 'Game not found' })
  findForecast(
    @Param('appid', ParseIdPipe) appid: number,
  ): Promise<ForecastResponseDto> {
    return this.gamesService.findForecast(appid);
  }

  @Get(':appid/flags')
  @ApiOperation({
    summary: 'Get anomaly flags of a game for the last 7 checked days',
  })
  @ApiOkResponse({ type: FlagsResponseDto })
  @ApiNotFoundResponse({ description: 'Game not found' })
  findFlags(
    @Param('appid', ParseIdPipe) appid: number,
  ): Promise<FlagsResponseDto> {
    return this.gamesService.findFlags(appid);
  }
}
