import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator.js';
import { DepartmentResponseDto } from './dto/department-response.dto.js';
import { InstitutionResponseDto } from './dto/institution-response.dto.js';
import { ListDepartmentsQueryDto } from './dto/list-departments.query.dto.js';
import { ListInstitutionsQueryDto } from './dto/list-institutions.query.dto.js';
import { PositionResponseDto } from './dto/position-response.dto.js';
import { ReferenceService } from './reference.service.js';

/**
 * Controller exposing the read-only reference data: the institutions, the
 * departments and the positions.
 *
 * The routes are public and read from seeded PostgreSQL reference rows.
 * They exist for the dropdowns of the affiliation and the education
 * forms.
 */
@ApiTags('reference')
@Public()
@Controller('reference')
export class ReferenceController {
  constructor(private readonly referenceService: ReferenceService) {}

  @ApiOperation({
    summary: 'Tìm kiếm danh sách các cơ quan (institutions)',
  })
  @ApiOkResponse({
    description: 'Danh sách các cơ quan phù hợp với từ khoá tìm kiếm',
    type: [InstitutionResponseDto],
  })
  @ApiBadRequestResponse({
    description: 'Tham số tìm kiếm hoặc phân trang không hợp lệ',
  })
  @Get('institutions')
  findInstitutions(
    @Query() query: ListInstitutionsQueryDto,
  ): Promise<InstitutionResponseDto[]> {
    return this.referenceService.findInstitutions(query);
  }

  @ApiOperation({
    summary: 'Lấy chi tiết một cơ quan theo định danh nội bộ',
  })
  @ApiParam({
    name: 'id',
    description: 'Định danh nội bộ của cơ quan (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'Chi tiết cơ quan yêu cầu',
    type: InstitutionResponseDto,
  })
  @ApiBadRequestResponse({
    description: 'Định danh cơ quan không đúng định dạng UUID',
  })
  @ApiNotFoundResponse({
    description: 'Không tìm thấy cơ quan yêu cầu',
  })
  @Get('institutions/:id')
  findInstitution(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<InstitutionResponseDto> {
    return this.referenceService.findInstitution(id);
  }

  @ApiOperation({
    summary: 'Lấy ảnh logo đã lưu của một cơ quan',
  })
  @ApiParam({
    name: 'id',
    description: 'Định danh nội bộ của cơ quan (UUID).',
    format: 'uuid',
  })
  @ApiOkResponse({
    description: 'Ảnh logo của cơ quan.',
  })
  @ApiBadRequestResponse({
    description: 'Định danh cơ quan không đúng định dạng UUID',
  })
  @ApiNotFoundResponse({
    description: 'Không tìm thấy logo của cơ quan yêu cầu',
  })
  @ApiServiceUnavailableResponse({
    description: 'Dịch vụ lưu trữ ảnh tạm thời không khả dụng',
  })
  @Get('institutions/:id/logo')
  async readInstitutionLogo(
    @Param('id', ParseUUIDPipe) id: string,
    @Res() response: Response,
  ): Promise<void> {
    const logo = await this.referenceService.openInstitutionLogo(id);
    await this.referenceService.streamInstitutionLogo(logo, response);
  }

  @ApiOperation({
    summary: 'Lấy danh sách các khoa / đơn vị (departments)',
  })
  @ApiOkResponse({
    description: 'Danh sách các khoa / đơn vị',
    type: [DepartmentResponseDto],
  })
  @ApiBadRequestResponse({
    description: 'Tham số bộ lọc không hợp lệ',
  })
  @Get('departments')
  findDepartments(
    @Query() query: ListDepartmentsQueryDto,
  ): Promise<DepartmentResponseDto[]> {
    return this.referenceService.findDepartments(query);
  }

  @ApiOperation({
    summary: 'Lấy danh sách các chức danh (positions)',
  })
  @ApiOkResponse({
    description: 'Danh sách các chức danh',
    type: [PositionResponseDto],
  })
  @Get('positions')
  findPositions(): Promise<PositionResponseDto[]> {
    return this.referenceService.findPositions();
  }
}
