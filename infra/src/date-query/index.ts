import { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from 'aws-lambda';

export const handler = async (event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> => {
  const corridorId = event.pathParameters?.id;
  const date = event.queryStringParameters?.date ?? new Date().toISOString().slice(0, 10);

  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      status: 'ok',
      corridorId,
      date,
      region: process.env.AWS_REGION,
      message: 'ThawLine DateQueryLambda live in us-east-1',
    }),
  };
};
