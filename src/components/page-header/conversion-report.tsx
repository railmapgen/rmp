import { Text, VStack } from '@chakra-ui/react';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { ConversionReport } from '../../util/archive-conversion';

/**
 * Presentational view of a ConversionReport (doc §3.3), shared by the RMP
 * "other tools" modal and the RMC archive import modal.
 */
export default function ConversionReportView({ report }: { report: ConversionReport }) {
    const { t } = useTranslation();
    const issues =
        report.warnings.length + report.dropped.length + report.approximated.length + report.unsupported.length;

    return (
        <VStack align="start" spacing={1} w="full" fontSize="xs">
            <Text w="full">{t('header.open.otherPlatform.reportCounts', { ...report.counts })}</Text>
            {report.timing && (
                <Text w="full">
                    {t('header.open.otherPlatform.reportTiming', {
                        target: report.timing.targetSeconds.toFixed(1),
                        actual: report.timing.actualSeconds.toFixed(1),
                        drift: report.timing.driftSeconds.toFixed(1),
                    })}
                </Text>
            )}
            {issues === 0 && (
                <Text w="full" color="gray.500">
                    {t('header.open.otherPlatform.reportNone')}
                </Text>
            )}
            {report.warnings.length > 0 && (
                <>
                    <Text w="full" fontWeight="bold">
                        {t('header.open.otherPlatform.reportWarnings')}
                    </Text>
                    {report.warnings.map((item, index) => (
                        <Text key={`w${index}`} w="full" color="orange.500">
                            {item.message}
                        </Text>
                    ))}
                </>
            )}
            {report.dropped.length > 0 && (
                <>
                    <Text w="full" fontWeight="bold">
                        {t('header.open.otherPlatform.reportDropped')}
                    </Text>
                    {report.dropped.map((item, index) => (
                        <Text key={`d${index}`} w="full" color="orange.500">
                            [{item.reason}] {item.ref ?? ''} {item.at !== undefined ? `@${item.at}` : ''}
                        </Text>
                    ))}
                </>
            )}
            {report.approximated.length > 0 && (
                <>
                    <Text w="full" fontWeight="bold">
                        {t('header.open.otherPlatform.reportApproximated')}
                    </Text>
                    {report.approximated.map((item, index) => (
                        <Text key={`a${index}`} w="full" color="gray.500">
                            {item.feature}: {item.strategy}
                        </Text>
                    ))}
                </>
            )}
            {report.unsupported.length > 0 && (
                <>
                    <Text w="full" fontWeight="bold">
                        {t('header.open.otherPlatform.reportUnsupported')}
                    </Text>
                    {report.unsupported.map((item, index) => (
                        <Text key={`u${index}`} w="full" color="gray.500">
                            {item.feature}: {item.reason}
                        </Text>
                    ))}
                </>
            )}
        </VStack>
    );
}
